import { z } from "zod";
export const cinemeta = "https://v3-cinemeta.strem.io";
const https = z.url({ protocol: /^https$/ }).refine((value) => {
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
});
export const addonSchema = z.object({
  name: z.string().trim().min(1).max(120),
  base: https.refine(
    (s) => s.length < 4096 && !s.includes("?") && !s.includes("#"),
  ),
});
export type Addon = z.infer<typeof addonSchema>;
const youtubeID = z.string().regex(/^[\w-]{11}$/);
// Only public, independently hosted files may appear here. Every client can see these URLs.
export const publicMedia = z.record(
  z.string().regex(/^(?:[\w-]{11}|tt\d+(?::\d+:\d+)?)$/),
  z.object({ video: https, audio: https.optional() }),
);
export type PublicMedia = z.infer<typeof publicMedia>;
const id = z.string().regex(/^[\w:-]+$/);
const episode = z.object({
  id,
  season: z.number(),
  episode: z.number(),
  title: z.string().optional(),
  name: z.string().optional(),
  overview: z.string().nullish(),
  thumbnail: https.nullish().catch(undefined),
});
export const movie = z.object({
  id,
  type: z.enum(["movie", "series"]),
  name: z.string(),
  poster: https.nullish().catch(undefined),
  background: https.nullish().catch(undefined),
  logo: https.nullish().catch(undefined),
  releaseInfo: z.string().nullish(),
  year: z.coerce.string().optional(),
  description: z.string().nullish(),
  runtime: z.string().nullish(),
  imdbRating: z.coerce.string().optional(),
  genres: z.array(z.string()).nullish(),
  genre: z.array(z.string()).nullish(),
  videos: z.array(episode).catch([]),
  trailers: z.array(z.object({ source: youtubeID })).catch([]),
  trailerStreams: z.array(z.object({ ytId: youtubeID })).catch([]),
});
export type Movie = z.infer<typeof movie>;
export type Source = {
  title: string;
  video?: string;
  audio?: string;
  yt?: string;
  thumbnail?: string;
  subtitles?: { url: string; lang: string }[];
};
export type WatchItem = {
  movie: Movie;
  videoId: string;
  position: number;
  duration: number;
  updated: number;
};
export type RasterTrack = { url: string; size: number; itag: number };
export type RasterMedia = {
  video: RasterTrack;
  audio: RasterTrack;
  duration: number;
  expires: number;
};
export type CanvasSource = Source & {
  video: string;
  raster?: RasterMedia;
  theme?: "youtube" | "stremio";
  stremio?: boolean;
  logo?: string | null;
  artwork?: string | null;
  service?: string;
  captionLookup?: { addons: Addon[]; type: Movie["type"]; videoId: string };
  resumeAt?: number;
  onProgress?: (position: number, duration: number, ended: boolean) => void;
};
export type Torrent = {
  quality: string;
  label: string;
  hash: string;
  index: number;
  trackers: string[];
  include: string[];
};
export type Episode = z.infer<typeof episode>;
async function json(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(14000);
  const result = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!result.ok) throw Error("Zdroj není dostupný.");
  return result.json();
}
export function manifestUrl(address: string) {
  const url = new URL(address.trim().replace(/^stremio:\/\//i, "https://"));
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (
    !https.safeParse(url.href).success ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith("/manifest.json")
  )
    throw Error();
  return url.href;
}
export async function loadAddon(address: string): Promise<Addon> {
  const href = manifestUrl(address);
  const data = await json(href);
  const manifest = z
    .object({
      name: z.string(),
      resources: z.array(z.union([z.string(), z.object({ name: z.string() })])),
    })
    .parse(data);
  if (
    !manifest.resources.some(
      (r) => (typeof r === "string" ? r : r.name) === "stream",
    )
  )
    throw Error();
  return addonSchema.parse({
    name: manifest.name,
    base: href.slice(0, -14),
  });
}
export async function catalog(path: string) {
  const data = await json(cinemeta + "/catalog/" + path + ".json");
  return z
    .object({ metas: z.array(z.unknown()) })
    .parse(data)
    .metas.flatMap((item) => {
      const result = movie.safeParse(item);
      return result.success ? [result.data] : [];
    })
    .slice(0, 32);
}
export async function detail(type: Movie["type"], key: string) {
  const data = await json(
    cinemeta + "/meta/" + type + "/" + id.parse(key) + ".json",
  );
  return movie.parse(data.meta);
}
export async function subtitleList(
  lookup: NonNullable<CanvasSource["captionLookup"]>,
  signal: AbortSignal,
) {
  const path =
    "/subtitles/" + lookup.type + "/" + id.parse(lookup.videoId) + ".json";
  const row = z.object({
    url: https,
    lang: z.string(),
    label: z.string().optional(),
  });
  const results = await Promise.allSettled(
    lookup.addons.map(async (addon) => {
      const response = await json(addon.base + path, signal);
      return z
        .array(z.unknown())
        .parse(response.subtitles)
        .flatMap((item) => {
          const data = row.safeParse(item).data;
          return data
            ? [
                {
                  url: data.url,
                  lang: (data.label || data.lang) + " · " + addon.name,
                },
              ]
            : [];
        });
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}
const streamEntry = z.object({
  subtitles: z
    .array(z.object({ url: https, lang: z.string() }))
    .optional()
    .catch(undefined),
  url: https.optional().catch(undefined),
  ytId: youtubeID.optional().catch(undefined),
  title: z.string().nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
});
const torrent = z.object({
  infoHash: z.string().regex(/^[a-f0-9]{40}$/i),
  fileIdx: z.number().int().min(-1).max(65535).nullish(),
  sources: z.array(z.string()).nullish().catch(undefined),
  announce: z.array(z.string()).nullish().catch(undefined),
  fileMustInclude: z.array(z.string()).nullish().catch(undefined),
});
export async function streams(
  addon: Addon,
  type: Movie["type"],
  key: string,
  signal: AbortSignal,
) {
  const data = await json(
    addon.base + "/stream/" + type + "/" + id.parse(key) + ".json",
    signal,
  );
  const list = z.array(z.unknown()).parse(data.streams);
  const direct: Source[] = [];
  const torrents: Torrent[] = [];
  for (const item of list) {
    const s = streamEntry.safeParse(item).data;
    if (!s) continue;
    const label = s.title || s.description || "";
    const title = [addon.name, s.name, label].filter(Boolean).join(" · ");
    if (s.url) {
      const yt = youtubeLink(s.url);
      direct.push(
        yt ? { title, yt } : { title, video: s.url, subtitles: s.subtitles },
      );
    } else if (s.ytId) direct.push({ title, yt: s.ytId });
    else {
      const t = torrent.safeParse(item).data;
      if (!t) continue;
      const quality = s.name?.trim() || addon.name;
      torrents.push({
        quality: quality.startsWith(addon.name)
          ? quality
          : addon.name + " · " + quality,
        label,
        hash: t.infoHash.toLowerCase(),
        index: t.fileIdx ?? -1,
        trackers: t.announce ?? t.sources ?? [],
        include: t.fileMustInclude ?? [],
      });
    }
  }
  return { direct, torrents, total: list.length };
}
export function youtubeLink(input: string) {
  const value = input.trim();
  // Keep ordinary eleven-letter searches such as "documentary" searchable.
  if (youtubeID.safeParse(value).success && /[0-9_-]|[a-z][A-Z]/.test(value))
    return value;
  try {
    const u = new URL(value);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    const [, prefix, key] = u.pathname.split("/");
    const candidate =
      host === "youtu.be"
        ? prefix
        : host === "youtube.com" || host === "youtube-nocookie.com"
          ? prefix === "watch"
            ? u.searchParams.get("v")
            : ["shorts", "embed", "live"].includes(prefix)
              ? key
              : null
          : null;
    return youtubeID.safeParse(candidate).data;
  } catch {
    return undefined;
  }
}
export function directLink(input: string) {
  return https.safeParse(input.trim()).data;
}
