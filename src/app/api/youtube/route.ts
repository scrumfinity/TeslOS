import { decode } from "html-entities";
import { z } from "zod";
import type { Channel, Clip, Feed } from "@/lib/youtube";

const channelId = z.string().regex(/^UC[\w-]{22}$/);
const videoId = z.string().regex(/^[\w-]{11}$/);
const image = z.object({ url: z.url({ protocol: /^https$/ }) });
const item = z.object({
  id: z.union([
    z.string(),
    z.object({
      channelId: z.string().optional(),
      videoId: z.string().optional(),
    }),
  ]),
  snippet: z.object({
    title: z.string(),
    channelId: z.string().optional(),
    channelTitle: z.string().optional(),
    customUrl: z.string().optional(),
    publishedAt: z.string().optional(),
    resourceId: z.object({ videoId: z.string().optional() }).optional(),
    thumbnails: z
      .object({
        default: image.optional(),
        medium: image.optional(),
        high: image.optional(),
      })
      .optional(),
  }),
  contentDetails: z
    .object({ relatedPlaylists: z.object({ uploads: z.string() }) })
    .optional(),
  statistics: z
    .object({
      subscriberCount: z.string().optional(),
      hiddenSubscriberCount: z.boolean().optional(),
    })
    .optional(),
});
const availability = z.object({
  id: videoId,
  status: z.object({ embeddable: z.boolean(), privacyStatus: z.string() }),
  contentDetails: z.object({
    contentRating: z.object({ ytRating: z.string().optional() }).optional(),
  }),
});
const response = z.object({
  items: z.array(item).default([]),
  nextPageToken: z.string().optional(),
});
type Item = z.infer<typeof item>;
function thumbnail(s: Item["snippet"]) {
  return (
    s.thumbnails?.medium?.url ||
    s.thumbnails?.high?.url ||
    s.thumbnails?.default?.url ||
    ""
  );
}
function channels(items: Item[]): Channel[] {
  return items.flatMap(({ id, snippet: s, statistics }) => {
    const key = channelId.safeParse(
      typeof id === "string" ? id : id.channelId,
    ).data;
    return key
      ? [
          {
            id: key,
            title: decode(s.title),
            avatar: thumbnail(s),
            handle: s.customUrl,
            subscribers: statistics?.hiddenSubscriberCount
              ? undefined
              : statistics?.subscriberCount,
          },
        ]
      : [];
  });
}
function videos(items: Item[]): Clip[] {
  return items.flatMap(({ id, snippet: s }) => {
    const key = videoId.safeParse(
      typeof id === "string" ? s.resourceId?.videoId : id.videoId,
    ).data;
    if (
      !key ||
      !s.channelId ||
      !channelId.safeParse(s.channelId).success ||
      !thumbnail(s)
    )
      return [];
    return [
      {
        yt: key,
        title: decode(s.title),
        channel: s.channelTitle || "",
        channelId: s.channelId,
        thumbnail: thumbnail(s),
        published: s.publishedAt || "",
      },
    ];
  });
}
class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const cache = new Map<string, { until: number; data: Promise<unknown> }>();
const counts = new Map<string, { until: number; total: number }>();
function limit(kind: string, max: number) {
  const now = Date.now();
  const entry = counts.get(kind);
  if (!entry || entry.until <= now)
    counts.set(kind, { until: now + 60000, total: 1 });
  else if (++entry.total > max)
    throw new ApiError(429, "Příliš mnoho dotazů. Zkuste to za minutu.");
}
function request(
  resource: "search" | "playlistItems" | "channels" | "videos",
  params: Record<string, string>,
) {
  const key =
    process.env.TESLOS_E2E === "1" ? undefined : process.env.YOUTUBE_API_KEY;
  if (!key)
    throw new ApiError(
      503,
      "YouTube není nastavený. Vložte odkaz nebo vyberte volný film.",
    );
  const query = resource + "?" + new URLSearchParams(params);
  const existing = cache.get(query);
  if (existing && existing.until > Date.now()) return existing.data;
  // Share concurrent requests and protect the project quota even across anonymous sessions.
  limit(resource, resource === "search" ? 10 : 60);
  const data = fetch("https://www.googleapis.com/youtube/v3/" + query, {
    headers: { "X-Goog-Api-Key": key },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  })
    .then(async (r) => {
      if (r.status === 403 || r.status === 429)
        throw new ApiError(
          503,
          "YouTube odmítl dotaz. Zkontrolujte klíč a dostupnou kvótu.",
        );
      if (!r.ok) throw new ApiError(502, "YouTube nedokázal načíst výsledky.");
      return r.json() as Promise<unknown>;
    })
    .catch((e) => {
      cache.delete(query);
      throw e;
    });
  if (cache.size >= 300) cache.delete(cache.keys().next().value!);
  cache.set(query, { until: Date.now() + 600000, data });
  return data;
}
async function playable(items: Item[]) {
  const clips = videos(items);
  if (!clips.length) return clips;
  // One additional batch for the whole page. If status lookup is unavailable,
  // the visible YouTube player still handles playback and access restrictions.
  try {
    const data = z
      .object({ items: z.array(availability) })
      .parse(
        await request("videos", {
          part: "status,contentDetails",
          id: clips.map((c) => c.yt).join(","),
          fields:
            "items(id,status(embeddable,privacyStatus),contentDetails/contentRating)",
        }),
      );
    const info = new Map(data.items.map((i) => [i.id, i]));
    return clips.flatMap((c) => {
      const entry = info.get(c.yt);
      if (!entry || entry.status.privacyStatus === "private") return [];
      return [
        {
          ...c,
          externalOnly:
            !entry.status.embeddable ||
            entry.contentDetails.contentRating?.ytRating === "ytAgeRestricted",
        },
      ];
    });
  } catch {
    return clips;
  }
}
async function feed(url: URL): Promise<Feed> {
  const p = url.searchParams;
  const q = p.get("q")?.trim(),
    channel = p.get("channel"),
    page = p.get("page"),
    kind = p.get("kind") || "all";
  if (page && !/^[\w=-]{1,300}$/.test(page))
    throw new ApiError(400, "Neplatná stránka.");
  const cursor: Record<string, string> = {};
  if (page) cursor.pageToken = page;
  if (channel) {
    const query: Record<string, string> = {
      part: "snippet,statistics,contentDetails",
    };
    if (channelId.safeParse(channel).success) query.id = channel;
    else if (/^@[\p{L}\p{N}._-]{3,40}$/u.test(channel))
      query.forHandle = channel;
    else throw new ApiError(400, "Neplatný kanál.");
    const info = response.parse(await request("channels", query));
    const playlistId = info.items[0]?.contentDetails?.relatedPlaylists.uploads;
    if (!playlistId) throw new ApiError(404, "Kanál se nepodařilo najít.");
    const uploads = response.parse(
      await request("playlistItems", {
        part: "snippet",
        playlistId,
        maxResults: "18",
        ...cursor,
      }),
    );
    return {
      channels: channels(info.items),
      videos: await playable(uploads.items),
      next: uploads.nextPageToken,
    };
  }
  if (!q || q.length > 120 || !["all", "video", "channel"].includes(kind))
    throw new ApiError(400, "Zadejte název videa nebo kanálu do 120 znaků.");
  const results = response.parse(
    await request("search", {
      q,
      part: "snippet",
      type: kind === "all" ? "video,channel" : kind,
      maxResults: "24",
      order: "relevance",
      relevanceLanguage: "cs",
      regionCode: "CZ",
      ...cursor,
    }),
  );
  return {
    channels: channels(results.items),
    videos: await playable(results.items),
    next: results.nextPageToken,
  };
}
export async function GET(req: Request) {
  try {
    return Response.json(await feed(new URL(req.url)), {
      headers: { "Cache-Control": "private, max-age=120" },
    });
  } catch (e) {
    return e instanceof ApiError
      ? Response.json({ error: e.message }, { status: e.status })
      : Response.json(
          { error: "YouTube neodpověděl. Zkuste to znovu." },
          { status: 502 },
        );
  }
}
