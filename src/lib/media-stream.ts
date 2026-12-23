import type Hls from "hls.js";
import { captionText, type Caption } from "./playback";

export type TrackEvents = {
  audioTracks: (names: string[]) => void;
  selected: (index: number) => void;
  subtitles: (names: string[]) => void;
  cues: (incoming: Caption[]) => void;
  fail: () => void;
};

// Automatic bitrate selection still operates below the cap. Avoid a costly
// top rendition when a smooth, power-efficient alternative is available.
async function chooseCeiling(
  hls: Hls,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const levels = hls.levels;
  if (levels.length < 2) return;
  const pixels = Math.min(
    1920 * 1080,
    canvas.clientWidth * canvas.clientHeight * devicePixelRatio ** 2,
  );
  const eligible = levels
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => !l.width || l.width * l.height <= pixels * 1.15);
  const cap = (n: number) => {
    if (
      !signal.aborted &&
      (hls.autoLevelCapping === -1 || hls.autoLevelCapping > n)
    )
      hls.autoLevelCapping = n;
  };
  cap(eligible.at(-1)?.i ?? 0);
  if (!navigator.mediaCapabilities?.decodingInfo) return;
  const results = await Promise.all(
    eligible.map(async ({ l, i }) => {
      if (!l.videoCodec || !l.width || !l.height || !l.bitrate) return;
      try {
        const info = await navigator.mediaCapabilities.decodingInfo({
          type: "media-source",
          video: {
            contentType: 'video/mp4; codecs="' + l.videoCodec + '"',
            width: l.width,
            height: l.height,
            bitrate: l.bitrate,
            framerate: l.frameRate || 30,
          },
        });
        return { i, info };
      } catch {
        return;
      }
    }),
  );
  const efficient = [...results]
    .reverse()
    .find((r) => r?.info.supported && r.info.smooth && r.info.powerEfficient);
  if (efficient && results.at(-1)) cap(efficient.i);
}

export async function attachStream(
  media: HTMLMediaElement,
  url: string,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  events: TrackEvents,
  withAudio: boolean,
) {
  if (!/\.m3u8(?:[?#]|$)/i.test(url)) {
    media.src = url;
    return;
  }
  const { default: Hls } = await import("hls.js");
  if (signal.aborted) return;
  if (!Hls.isSupported()) {
    if (!media.canPlayType("application/vnd.apple.mpegurl")) throw Error("HLS");
    media.src = url;
    return;
  }
  const hls = new Hls({
    debug:
      typeof localStorage !== "undefined" &&
      localStorage.getItem("teslos.hls-debug") === "1",
    enableWorker: true,
    useMediaCapabilities: true,
    capLevelOnFPSDrop: true,
    maxBufferLength: 24,
    maxMaxBufferLength: 45,
    backBufferLength: 10,
    manifestLoadingTimeOut: 30000,
    manifestLoadingMaxRetry: 4,
    levelLoadingTimeOut: 30000,
    levelLoadingMaxRetry: 4,
    fragLoadingTimeOut: 60000,
    fragLoadingMaxRetry: 6,
    renderTextTracksNatively: false,
    ...(!withAudio
      ? { audioStreamController: undefined, audioTrackController: undefined }
      : {}),
  });
  signal.addEventListener("abort", () => hls.destroy(), { once: true });
  if (withAudio) {
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, data) =>
      events.audioTracks(
        data.audioTracks.map((t) => t.name || t.lang || "Výchozí"),
      ),
    );
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, data) =>
      events.selected(data.id),
    );
  }
  if (media instanceof HTMLVideoElement) {
    hls.on(
      Hls.Events.MANIFEST_PARSED,
      () => void chooseCeiling(hls, canvas, signal),
    );
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_, data) =>
      events.subtitles(
        data.subtitleTracks.map((t) => t.name || t.lang || "Titulky"),
      ),
    );
    hls.on(Hls.Events.CUES_PARSED, (_, data) => {
      if (data.type === "subtitles")
        events.cues(
          data.cues.map((c: VTTCue) => ({
            start: c.startTime,
            end: c.endTime,
            text: captionText(c.text || ""),
          })),
        );
    });
  }
  hls.on(Hls.Events.ERROR, (_, data) => {
    if (data.fatal) events.fail();
  });
  hls.attachMedia(media);
  hls.loadSource(url);
  return hls;
}
