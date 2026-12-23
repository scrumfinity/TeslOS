import { z } from "zod";
import type { RasterMedia } from "./media";

const track = z.object({
  url: z.string().url(),
  size: z.number().nonnegative().catch(0),
  itag: z.number().int(),
});
const resolved = z.object({
  video: track,
  audio: track,
  duration: z.number().nonnegative().catch(0),
  expires: z.number(),
});

export async function resolveYoutube(
  videoId: string,
  signal: AbortSignal,
): Promise<RasterMedia> {
  const response = await fetch(
    "/api/youtube/resolve?videoId=" + encodeURIComponent(videoId),
    {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(45000),
      ]),
    },
  );
  if (!response.ok)
    throw Error("YouTube video se nepodařilo připravit.");
  return resolved.parse(await response.json());
}
