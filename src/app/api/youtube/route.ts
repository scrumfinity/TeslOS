import { getAuth } from "@/lib/auth";
import { z } from "zod";
const limits = new Map<string, number>();
export async function GET(req: Request) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key)
    return Response.json(
      { error: "Vyhledávání není nastavené. Vložte odkaz na video." },
      { status: 503 },
    );
  const check = await getAuth().GET(
    new Request(new URL("/api/auth/get-session", req.url), {
      headers: req.headers,
    }),
  );
  const session = check.ok ? await check.json() : null;
  if (!session)
    return Response.json(
      { error: "Pro vyhledávání se přihlaste nebo vložte odkaz přímo." },
      { status: 401 },
    );
  const q = new URL(req.url).searchParams.get("q")?.trim();
  if (!q || q.length > 120)
    return Response.json({ error: "Zadejte kratší dotaz." }, { status: 400 });
  const now = Date.now();
  for (const [id, until] of limits) if (now >= until) limits.delete(id);
  if (limits.has(session.user.id))
    return Response.json(
      { error: "Před dalším hledáním chvíli počkejte." },
      { status: 429 },
    );
  limits.set(session.user.id, now + 4000);
  try {
    const params = new URLSearchParams({
      q,
      part: "snippet",
      type: "video",
      videoEmbeddable: "true",
      videoSyndicated: "true",
      maxResults: "18",
    });
    const res = await fetch(
      "https://www.googleapis.com/youtube/v3/search?" + params,
      {
        headers: { "X-Goog-Api-Key": key },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) throw Error();
    const data = z
      .object({
        items: z.array(
          z.object({
            id: z.object({ videoId: z.string().regex(/^[\w-]{11}$/) }),
            snippet: z.object({ title: z.string(), channelTitle: z.string() }),
          }),
        ),
      })
      .parse(await res.json());
    return Response.json(
      data.items.map((i) => ({
        yt: i.id.videoId,
        title: i.snippet.title,
        channel: i.snippet.channelTitle,
      })),
    );
  } catch {
    return Response.json(
      {
        error:
          "YouTube neodpověděl. Zkuste odkaz nebo zkontrolujte klíč a kvótu.",
      },
      { status: 502 },
    );
  }
}
