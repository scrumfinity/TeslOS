import type { CanvasSource } from "./media";
import { canvasOutput } from "./canvas-output";
import { attachStream, type TrackEvents } from "./media-stream";
import {
  NoAudioError,
  playbackHlsRaster,
  playbackRaster,
  playbackUrl,
} from "./playback";
import { createRasterPlayer } from "./raster-player";

export type Events = Omit<TrackEvents, "fail"> & {
  playing: (value: boolean) => void;
  waiting: (value: boolean) => void;
  blocked: (value: boolean) => void;
  error: (value: string) => void;
  progress: (value: number) => void;
  duration: (value: number) => void;
  seekable: (value: boolean) => void;
  time: (value: number) => void;
  stats: (value: string) => void;
};

function buffered(media: HTMLMediaElement) {
  const { buffered, currentTime } = media;
  for (let i = 0; i < buffered.length; i++) {
    if (
      buffered.start(i) <= currentTime + 0.05 &&
      buffered.end(i) > currentTime
    )
      return buffered.end(i) - currentTime;
  }
  return 0;
}

export function createPlayer(
  canvas: HTMLCanvasElement,
  source: CanvasSource,
  position: { current: number | undefined },
  force: boolean,
  events: Events,
) {
  const raster = playbackRaster(source);
  if (raster)
    return createRasterPlayer(
      canvas,
      source,
      { kind: "tracks", ...raster },
      position,
      events,
    );
  const hls = playbackHlsRaster(source, force);
  if (hls)
    return createRasterPlayer(
      canvas,
      source,
      { kind: "hls", masterUrl: hls },
      position,
      events,
    );
  const controller = new AbortController();
  const { signal } = controller;
  // Native decoding (including platform hardware codecs) with no DOM video,
  // remote playback, fullscreen video surface or picture-in-picture.
  const video = document.createElement("video");
  video.playsInline = true;
  video.disablePictureInPicture = true;
  video.setAttribute("webkit-playsinline", "");
  video.setAttribute("x-webkit-airplay", "deny");
  const split = !!source.audio && source.audio !== source.video;
  const sound = split ? document.createElement("audio") : video;
  const media = split ? [video, sound] : [video];
  video.muted = split;
  for (const m of media) {
    m.disableRemotePlayback = true;
    m.crossOrigin = "anonymous";
    m.preload = "auto";
  }
  const output = canvasOutput(video, canvas);
  let picture: Awaited<ReturnType<typeof attachStream>>, audio: typeof picture;
  let resume = position.current ?? source.resumeAt ?? 0;
  let requested = true,
    ready = false,
    blocked = false,
    hold = false,
    completed = false;
  let generation = 0,
    lastSave = 0,
    lastProgress = performance.now(),
    lastVideoTime = 0;
  let lastSync = 0,
    lastStats = performance.now(),
    lastFrames = 0;
  const canSeek = () =>
    Number.isFinite(video.duration) &&
    media.every((m) => m.seekable.length > 0);
  function save() {
    if (
      !source.onProgress ||
      completed ||
      resume > 0 ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      sound.currentTime < 0.5 ||
      media.some((m) => m.error)
    )
      return;
    completed =
      media.some((m) => m.ended) || sound.currentTime >= video.duration;
    source.onProgress(sound.currentTime, video.duration, completed);
    lastSave = Date.now();
  }
  function stop() {
    generation++;
    for (const m of media) m.pause();
  }
  function pause() {
    save();
    requested = false;
    hold = false;
    stop();
    events.playing(false);
    events.waiting(false);
  }
  function dispose() {
    if (signal.aborted) return;
    save();
    controller.abort();
    stop();
    output.dispose();
    clearInterval(timer);
    for (const m of media) {
      m.removeAttribute("src");
      m.load();
    }
  }
  function fail(reason?: unknown) {
    if (signal.aborted) return;
    pause();
    dispose();
    events.error(
      reason instanceof NoAudioError
        ? "Zdroj neobsahuje zvukovou stopu. Vyberte jinou verzi."
        : "Zdroj se nepodařilo přehrát. Zkontrolujte formát, zvukovou stopu a povolení CORS.",
    );
  }
  function play() {
    if (!ready || signal.aborted) return;
    if (media.some((m) => m.ended)) {
      completed = false;
      for (const m of media) m.currentTime = 0;
    }
    requested = true;
    blocked = false;
    hold = false;
    lastProgress = performance.now();
    const id = ++generation;
    events.blocked(false);
    events.playing(true);
    Promise.all(media.map((m) => m.play())).catch((e) => {
      if (signal.aborted || id !== generation) return;
      if (e.name === "NotAllowedError" || e.name === "AbortError") {
        pause();
        blocked = true;
        events.blocked(true);
      } else fail(e);
    });
  }
  function seek(t: number) {
    if (!canSeek() || signal.aborted) return;
    const target = Math.max(0, Math.min(t, video.duration));
    resume = 0;
    completed = false;
    lastProgress = performance.now();
    for (const m of media) m.currentTime = target;
    events.time(target);
  }
  function metadata() {
    events.duration(Number.isFinite(video.duration) ? video.duration : 0);
    events.seekable(canSeek());
    if (resume > 0 && canSeek()) {
      const target = resume;
      resume = 0;
      if (media.every((m) => target < m.duration)) seek(target);
    }
  }
  // Only independent files need cross-clock correction. A muxed stream
  // buffers and resumes natively without a timer that calls play() or seeks.
  function update() {
    if (signal.aborted) return;
    metadata();
    if (!requested || !ready) return;
    if (media.some((m) => m.ended)) {
      pause();
      return;
    }
    if (media.some((m) => m.seeking)) return;
    if (hold) {
      if (
        media.every(
          (m) =>
            m.readyState >= 3 &&
            (m.readyState === 4 ||
              buffered(m) >= Math.min(0.65, m.duration - m.currentTime)),
        )
      )
        play();
      return;
    }
    if (media.some((m) => m.readyState < 3 || m.paused)) return;
    events.waiting(false);
    if (!split) return;
    const drift = sound.currentTime - video.currentTime;
    const now = performance.now();
    if (Math.abs(drift) > 0.6 && now - lastSync > 4000 && canSeek()) {
      lastSync = now;
      video.playbackRate = sound.playbackRate;
      video.currentTime = sound.currentTime;
    } else {
      const rate =
        sound.playbackRate *
        (Math.abs(drift) < 0.05 ? 1 : drift > 0 ? 1.04 : 0.96);
      if (video.playbackRate !== rate) video.playbackRate = rate;
    }
  }
  function toggle() {
    if (!ready) return;
    if (requested && !blocked) pause();
    else play();
  }
  for (const m of media) {
    m.addEventListener("durationchange", metadata, { signal });
    m.addEventListener("loadedmetadata", metadata, { signal });
    for (const event of ["progress", "canplay", "playing", "seeked"]) {
      m.addEventListener(
        event,
        () => {
          events.progress(
            0.15 +
              (0.85 * media.reduce((s, v) => s + v.readyState, 0)) /
                (4 * media.length),
          );
          update();
        },
        { signal },
      );
    }
    m.addEventListener(
      "waiting",
      () => {
        if (!requested || m.readyState >= 3) return;
        events.waiting(true);
        if (
          split &&
          !hold &&
          m.currentTime > 0 &&
          !media.some((x) => x.seeking)
        ) {
          hold = true;
          stop();
        }
      },
      { signal },
    );
    m.addEventListener("error", fail, { signal });
    m.addEventListener("ended", pause, { signal });
  }
  sound.addEventListener(
    "timeupdate",
    () => {
      if (!resume && sound.currentTime > 0)
        position.current = sound.currentTime;
      events.time(sound.currentTime);
      if (requested && Date.now() - lastSave > 5000) save();
      if (split) update();
    },
    { signal },
  );
  window.addEventListener("pagehide", save, { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        toggle();
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        seek(sound.currentTime + (e.key === "ArrowLeft" ? -10 : 10));
    },
    { signal },
  );
  const timer = setInterval(() => {
    const now = performance.now();
    if (!requested || document.hidden || video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      lastProgress = now;
    } else if (now - lastProgress > 60000) {
      fail();
      return;
    }
    if (hold) update();
    const frames = output.frames();
    const fps = Math.round(((frames - lastFrames) * 1000) / (now - lastStats));
    lastStats = now;
    lastFrames = frames;
    const dropped = video.getVideoPlaybackQuality?.().droppedVideoFrames;
    if (video.videoWidth)
      events.stats(
        video.videoWidth +
          "×" +
          video.videoHeight +
          " · " +
          fps +
          " fps · vynecháno " +
          (dropped ?? "–") +
          " · zásoba " +
          Math.min(...media.map(buffered)).toFixed(1) +
          " s",
      );
  }, 1000);
  async function start() {
    const url = await playbackUrl(source, signal, force);
    if (signal.aborted) return;
    events.progress(0.15);
    const tracks = { ...events, fail };
    [picture, audio] = await Promise.all([
      attachStream(video, url, canvas, signal, tracks, !split),
      split
        ? attachStream(sound, source.audio!, canvas, signal, tracks, true)
        : undefined,
    ]);
    if (signal.aborted) return;
    ready = true;
    play();
  }
  start().catch(fail);
  return {
    dispose,
    toggle,
    seek,
    mute: (value: boolean) => {
      sound.muted = value;
    },
    volume: (value: number) => {
      sound.volume = value;
      sound.muted = value === 0;
    },
    speed: (value: number) => {
      for (const m of media) m.playbackRate = value;
    },
    audio: (id: number) => {
      const hls = split ? audio : picture;
      if (hls) hls.audioTrack = id;
    },
    subtitle: (id: number) => {
      if (picture) picture.subtitleTrack = id;
    },
  };
}
