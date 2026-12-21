import "server-only";
import { publicMedia, type PublicMedia } from "./media";
import { openMovies } from "./open-movies";

// Resolve a closed list of sources on the server. Clients never supply an upstream URL.
function configured(): PublicMedia {
  const json = process.env.TESLOS_PUBLIC_MEDIA;
  if (!json) return {};
  try {
    return publicMedia.parse(JSON.parse(json));
  } catch {
    console.warn("Invalid TESLOS_PUBLIC_MEDIA. Ignoring public media catalog.");
    return {};
  }
}
const entries = configured();
// The 720p progressive editions are published by Blender's Open Movies channel.
for (const film of openMovies)
  entries[film.yt] = {
    video:
      "https://video.blender.org/object-storage/web_videos/" +
      film.blenderId +
      "-720.mp4",
  };
export const upstreamMedia = new Map(Object.entries(entries));

// HLS manifests can refer to multiple hosts, encryption keys, and relative paths.
// Let the browser's HLS player fetch them directly under its normal CORS policy.
function path(id: string, track: string, url: string) {
  return /\.m3u8(?:[?#]|$)/i.test(url)
    ? url
    : "/api/media/" + encodeURIComponent(id) + "/" + track;
}
export function mediaCatalog(): PublicMedia {
  return Object.fromEntries(
    Array.from(upstreamMedia, ([id, { video, audio }]) => [
      id,
      {
        video: path(id, "video", video),
        ...(audio && audio !== video
          ? { audio: path(id, "audio", audio) }
          : {}),
      },
    ]),
  );
}
