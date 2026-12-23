import type { CanvasSource, RasterMedia } from "./media";
import { z } from "zod";

export const defaultStremioService =
  process.env.NEXT_PUBLIC_STREMIO_SERVICE_URL ||
  "https://media.teslos.app/stremio";

// YouTube sources resolved through the media service use the WebCodecs
// RasterPlayer instead of a detached <video> element.
export function playbackRaster(source: CanvasSource): RasterMedia | null {
  if (!source.raster) return null;
  const { video, audio, duration, expires } = source.raster;
  if (!video?.url || !audio?.url) return null;
  return { video, audio, duration, expires };
}

// Stremio Service (including hosted Torrentio streams) is played through the
// same WebCodecs canvas engine using the HLS v2 fMP4 playlists instead of a
// detached <video> element. This avoids Tesla pausing off-screen video
// elements while keeping audio alive and makes seek/resume reliable.
export function playbackHlsRaster(
  source: CanvasSource,
  force: boolean,
): string | null {
  if (!source.stremio) return null;
  if (source.audio && source.audio !== source.video) return null;
  if (/^(?:blob|data):/i.test(source.video)) return null;
  let mediaURL = source.video;
  if (mediaURL.startsWith("/")) {
    if (typeof window === "undefined") return null;
    mediaURL = new URL(mediaURL, window.location.origin).href;
  } else if (!/^https?:\/\//i.test(mediaURL)) return null;
  const service = source.service || defaultStremioService;
  const endpoint = service.replace(/\/+$/, "") + "/hlsv2/";
  const params = new URLSearchParams({ mediaURL });
  params.set("videoCodecs", "h264");
  params.set("audioCodecs", "aac");
  params.set("maxAudioChannels", "2");
  if (force) params.set("forceTranscoding", "1");
  const session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return endpoint + session + "/master.m3u8?" + params;
}

const probe = z.object({
  streams: z.array(
    z.object({
      track: z.string(),
      codec: z.string(),
      channels: z.number().optional(),
    }),
  ),
  format: z.object({ name: z.string() }),
});

// Keep progressive browser-native media direct. For other formats ask the
// selected Stremio Service to deliver H.264 and stereo AAC as adaptive HLS.
export async function playbackUrl(
  source: CanvasSource,
  signal: AbortSignal,
  force: boolean,
) {
  if (!source.service && !force) return source.video;
  const service = source.service || defaultStremioService;
  const params = new URLSearchParams({ mediaURL: source.video });
  const endpoint = service + "/hlsv2/";
  if (!force) {
    try {
      const r = await fetch(endpoint + "probe?" + params, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
      });
      if (!r.ok) return source.video;
      const info = probe.parse(await r.json());
      const audio = info.streams.filter((s) => s.track === "audio");
      if (!audio.length) throw new NoAudioError();
      if (
        /mp4|webm/.test(info.format.name) &&
        !info.format.name.includes("matroska") &&
        audio.length === 1 &&
        ["mp3", "aac", "opus", "vorbis"].includes(audio[0].codec) &&
        (audio[0].channels ?? 2) <= 2 &&
        info.streams.every(
          (s) =>
            s.track !== "subtitle" &&
            (s.track !== "video" || ["h264", "vp8", "vp9"].includes(s.codec)),
        )
      )
        return source.video;
    } catch (error) {
      if (signal.aborted || error instanceof NoAudioError) throw error;
      return source.video;
    }
  }
  params.set("videoCodecs", "h264");
  params.set("audioCodecs", "aac");
  params.set("maxAudioChannels", "2");
  if (force) params.set("forceTranscoding", "1");
  const session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return endpoint + session + "/master.m3u8?" + params;
}
export class NoAudioError extends Error {}

export type Caption = { start: number; end: number; text: string };
export function captionText(text: string) {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\{\\[^}]+\}/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}
function seconds(stamp: string) {
  return stamp
    .replace(",", ".")
    .split(":")
    .reduce((s, part) => s * 60 + Number(part), 0);
}
export function parseCaptions(input: string): Caption[] {
  return input
    .replace(/\r/g, "")
    .split(/\n[ \t]*\n/)
    .flatMap((block) => {
      const match = block.match(
        /^([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*\n([\s\S]+)/m,
      );
      if (!match) return [];
      const start = seconds(match[1]),
        end = seconds(match[2]);
      const text = captionText(match[3]);
      return end > start && text ? [{ start, end, text }] : [];
    });
}
