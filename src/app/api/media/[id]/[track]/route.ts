import { upstreamMedia } from "@/lib/server-media";
import { request as https } from "node:https";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";

type Context = { params: Promise<{ id: string; track: string }> };

// Stream with backpressure and stop pulling bytes on seek or close. No Next
// fetch cache, upstream redirects, credentials, or caller-controlled hosts.
async function relay(req: Request, ctx: Context) {
  const { id, track } = await ctx.params;
  const entry = upstreamMedia.get(id);
  const url =
    track === "video"
      ? entry?.video
      : track === "audio"
        ? entry?.audio
        : undefined;
  if (!url || /\.m3u8(?:[?#]|$)/i.test(url))
    return new Response(null, { status: 404 });
  const range = req.headers.get("range");
  if (range !== null && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range))
    return new Response(null, { status: 416 });
  try {
    const upstream = await new Promise<IncomingMessage>((resolve, reject) => {
      const request = https(
        url,
        {
          method: req.method,
          signal: req.signal,
          headers: {
            "User-Agent": "TeslOS/0.1 (Next.js media player)",
            "Accept-Encoding": "identity",
            ...(range ? { Range: range } : {}),
          },
        },
        resolve,
      );
      request.on("error", reject);
      request.setTimeout(25000, () => request.destroy(new Error("Timeout")));
      request.end();
    });
    const status = upstream.statusCode;
    const type =
      upstream.headers["content-type"]?.split(";")[0].trim().toLowerCase() ||
      "";
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    });
    for (const key of [
      "accept-ranges",
      "content-range",
      "content-length",
    ] as const) {
      const value = upstream.headers[key];
      if (value) headers.set(key, value);
    }
    if (status === 416) {
      upstream.destroy();
      headers.delete("content-length");
      return new Response(null, { status, headers });
    }
    if (
      (status !== 200 && status !== 206) ||
      !(
        /^(?:audio|video)\/[a-z0-9.+-]+$/.test(type) ||
        type === "application/octet-stream"
      )
    ) {
      upstream.destroy();
      return new Response(null, { status: 502 });
    }
    headers.set("Content-Type", type);
    if (req.method === "HEAD") {
      upstream.resume();
      return new Response(null, { status, headers });
    }
    return new Response(
      Readable.toWeb(upstream) as ReadableStream<Uint8Array>,
      { status, headers },
    );
  } catch {
    return new Response(null, { status: 502 });
  }
}
export { relay as GET, relay as HEAD };
