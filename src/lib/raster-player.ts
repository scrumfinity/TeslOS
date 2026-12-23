import type { CanvasSource, RasterMedia } from "./media";
import { canvasFrameOutput } from "./canvas-output";
import type { Events } from "./canvas-player";

const WORKLET = `
class RasterAudioProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.capacity = 1 << 20;
    this.left = new Float32Array(this.capacity);
    this.right = new Float32Array(this.capacity);
    this.readIndex = 0;
    this.size = 0;
    this.phase = 0;
    this.rate = 1;
    this.playing = false;
    this.startTime = (options && options.processorOptions && options.processorOptions.startTime) || 0;
    this.played = 0;
    this.lastReported = 0;
    this.reportFrames = 0;
    this.port.onmessage = (event) => {
      const message = event.data;
      if (!message) return;
      if (message.type === "audio") {
        const left = new Float32Array(message.left);
        const right = message.right ? new Float32Array(message.right) : left;
        const n = left.length;
        for (let i = 0; i < n; i++) {
          if (this.size >= this.capacity) break;
          const write = (this.readIndex + this.size) % this.capacity;
          this.left[write] = left[i];
          this.right[write] = right[i];
          this.size++;
        }
      } else if (message.type === "play") {
        this.playing = true;
      } else if (message.type === "pause") {
        this.playing = false;
        this.report();
      } else if (message.type === "rate") {
        this.rate = Math.max(0.25, Math.min(4, Number(message.value) || 1));
      } else if (message.type === "reset") {
        this.readIndex = 0;
        this.size = 0;
        this.phase = 0;
        this.played = 0;
        this.lastReported = 0;
        this.startTime = Number(message.time) || 0;
        this.playing = false;
      }
    };
  }
  report() {
    this.port.postMessage({
      type: "clock",
      time: this.startTime + this.played / sampleRate,
      buffered: this.size / sampleRate,
      frame: currentFrame,
    });
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const leftOut = out[0];
    const rightOut = out[1] || out[0];
    const n = leftOut.length;
    if (!this.playing) {
      leftOut.fill(0);
      if (rightOut !== leftOut) rightOut.fill(0);
      return true;
    }
    let consumed = 0;
    for (let i = 0; i < n; i++) {
      if (this.size <= 0) {
        leftOut[i] = 0;
        if (rightOut !== leftOut) rightOut[i] = 0;
        this.phase = 0;
        continue;
      }
      const i0 = this.readIndex;
      const i1 = (this.readIndex + 1) % this.capacity;
      const fraction = this.size > 1 ? this.phase : 0;
      const l0 = this.left[i0], l1 = this.left[i1];
      const r0 = this.right[i0], r1 = this.right[i1];
      leftOut[i] = l0 + (l1 - l0) * fraction;
      if (rightOut !== leftOut) rightOut[i] = r0 + (r1 - r0) * fraction;
      this.phase += this.rate;
      while (this.phase >= 1 && this.size > 0) {
        this.phase -= 1;
        this.readIndex = (this.readIndex + 1) % this.capacity;
        this.size--;
        consumed++;
      }
    }
    this.played += consumed;
    this.reportFrames += n;
    if (this.reportFrames >= 1024) {
      this.reportFrames = 0;
      this.report();
    }
    return true;
  }
}
registerProcessor("teslos-raster-audio", RasterAudioProcessor);
`;

type AudioPacket = {
  left: Float32Array;
  right: Float32Array;
  timestamp: number;
  sampleRate: number;
  frames: number;
};

class Resampler {
  private pos = 0;
  private prevLeft = 0;
  private prevRight = 0;
  private started = false;
  constructor(
    private inputRate: number,
    private outputRate: number,
  ) {}
  push(
    left: Float32Array,
    right: Float32Array,
  ): { left: Float32Array; right: Float32Array } {
    if (this.inputRate === this.outputRate || !left.length)
      return { left, right };
    const n = left.length;
    const step = this.inputRate / this.outputRate;
    if (!this.started) {
      this.started = true;
      this.pos = 0;
      this.prevLeft = left[0];
      this.prevRight = right[0];
    }
    const outLeft: number[] = [],
      outRight: number[] = [];
    while (this.pos <= n - 1) {
      const i = Math.floor(this.pos);
      const fraction = this.pos - i;
      const l0 = i < 0 ? this.prevLeft : left[i];
      const r0 = i < 0 ? this.prevRight : right[i];
      const l1 = i + 1 < n ? left[i + 1] : i < 0 ? left[0] : left[n - 1];
      const r1 = i + 1 < n ? right[i + 1] : i < 0 ? right[0] : right[n - 1];
      outLeft.push(l0 + (l1 - l0) * fraction);
      outRight.push(r0 + (r1 - r0) * fraction);
      this.pos += step;
    }
    this.pos -= n;
    this.prevLeft = left[n - 1];
    this.prevRight = right[n - 1];
    return {
      left: Float32Array.from(outLeft),
      right: Float32Array.from(outRight),
    };
  }
}

function errorNamed(name: string) {
  const error = new Error(name);
  error.name = name;
  return error;
}

export type RasterPlayback =
  | ({ kind: "tracks" } & RasterMedia)
  | { kind: "hls"; masterUrl: string; duration?: number };

export function createRasterPlayer(
  canvas: HTMLCanvasElement,
  source: CanvasSource,
  raster: RasterPlayback,
  position: { current: number | undefined },
  events: Events,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const output = canvasFrameOutput(canvas);
  let disposed = false;
  let ready = false;
  let requested = false;
  let blocked = false;
  let completed = false;
  let finished = false;
  let generation = 0;
  let clock = 0;
  let duration =
    raster.kind === "tracks" ? raster.duration || 0 : raster.duration || 0;
  let workerEnded = false;
  let workletReady = false;
  let firstFrame = false;
  let presented = 0;
  let dropped = 0;
  let playbackRate = 1;
  let volume = 1;
  let muted = false;
  let resume = position.current ?? source.resumeAt ?? 0;
  let lastSave = 0;
  let lastUiTime = 0;
  let lastWorkerClock = -1;
  let lastStats = performance.now();
  let lastPresented = 0;
  let lastLog = performance.now();
  let audioBufferedEnd = 0;
  let videoWidth = 0;
  let videoHeight = 0;
  let audioMeta = { sampleRate: 48000, channels: 2 };
  let audioContext: AudioContext | null = null;
  let worklet: AudioWorkletNode | null = null;
  let gain: GainNode | null = null;
  let resampler: Resampler | null = null;
  let workletUrl: string | null = null;
  let workletBuffer = 0;
  let raf = 0;
  const frames: { frame: VideoFrame; timestamp: number }[] = [];
  const pendingAudio: AudioPacket[] = [];

  const ua = (
    navigator as Navigator & {
      userActivation?: { hasBeenActive: boolean; isActive: boolean };
    }
  ).userActivation;

  if (typeof VideoDecoder === "undefined" || typeof AudioDecoder === "undefined") {
    events.error(
      "Tento prohlížeč neumí přehrát YouTube video. Vyberte jinou verzi zdroje.",
    );
    output.dispose();
    return {
      dispose: () => {},
      toggle: () => {},
      seek: () => {},
      mute: () => {},
      volume: () => {},
      speed: () => {},
      audio: () => {},
      subtitle: () => {},
    };
  }
  let worker: Worker | null = null;
  let workerGeneration = 0;
  let wantPlay = true;

  function logCounts() {
    if (presented || dropped)
      console.debug(
        "RasterPlayer frames presented=" + presented + " dropped=" + dropped,
      );
  }
  function stopTick() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  function ensureTick() {
    if (!raf && !disposed && requested) raf = requestAnimationFrame(tick);
  }
  function save(forceEnded = false) {
    if (!source.onProgress || !duration || resume > 0) return;
    const ended =
      forceEnded ||
      completed ||
      (duration > 0 && clock >= duration - 0.05);
    if (!ended && clock < 0.5) return;
    source.onProgress(Math.min(clock, duration), duration, ended);
    lastSave = Date.now();
  }
  function presentDue() {
    if (disposed) return;
    const due = clock + 0.045;
    while (frames.length) {
      const entry = frames[0];
      if (entry.timestamp > due) break;
      frames.shift();
      if (entry.timestamp < clock - 0.1) {
        dropped++;
        entry.frame.close();
        continue;
      }
      try {
        output.draw(entry.frame);
        presented++;
        if (!firstFrame) {
          firstFrame = true;
          events.waiting(false);
          events.progress(1);
        }
      } catch {
        entry.frame.close();
      }
    }
  }
  function tick() {
    raf = 0;
    if (disposed || !requested) return;
    presentDue();
    ensureTick();
  }
  function checkEnd() {
    if (
      finished ||
      disposed ||
      !requested ||
      !workerEnded ||
      frames.length > 0 ||
      workletBuffer > 0.03 ||
      clock < 0.1 ||
      !firstFrame
    )
      return;
    finish();
  }
  function finish() {
    if (finished) return;
    finished = true;
    completed = true;
    requested = false;
    wantPlay = false;
    stopTick();
    worklet?.port.postMessage({ type: "pause" });
    events.playing(false);
    events.waiting(false);
    events.time(duration || clock);
    save(true);
    logCounts();
  }
  function pause() {
    save();
    requested = false;
    wantPlay = false;
    stopTick();
    worklet?.port.postMessage({ type: "pause" });
    events.playing(false);
    events.waiting(false);
  }
  function fail(error: unknown) {
    if (disposed || signal.aborted) return;
    const message =
      error instanceof Error && error.name === "AudioError"
        ? "Zvuk YouTube se nepodařilo spustit. Klepněte na tlačítko Přehrát."
        : "YouTube video se nepodařilo přehrát. Zkontrolujte připojení a zkuste to znovu.";
    pause();
    dispose();
    events.error(message);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    generation++;
    save();
    logCounts();
    controller.abort();
    stopTick();
    workerGeneration++;
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      worker = null;
    }
    clearInterval(timer);
    for (const entry of frames) entry.frame.close();
    frames.length = 0;
    pendingAudio.length = 0;
    try {
      worklet?.disconnect();
      gain?.disconnect();
    } catch {}
    worklet = null;
    gain = null;
    workletReady = false;
    const context = audioContext;
    audioContext = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    if (workletUrl) {
      URL.revokeObjectURL(workletUrl);
      workletUrl = null;
    }
    output.dispose();
  }

  function postAudio(packet: AudioPacket) {
    if (!worklet || !workletReady || !audioContext) return;
    const targetRate = audioContext.sampleRate;
    let left = packet.left;
    let right = packet.right;
    if (left === right) right = left;
    if (packet.sampleRate !== targetRate) {
      if (!resampler) resampler = new Resampler(packet.sampleRate, targetRate);
      const resampled = resampler.push(left, right);
      left = resampled.left;
      right = resampled.right;
    }
    if (!left.length) return;
    const leftCopy = left.slice();
    const rightCopy = right === left ? leftCopy : right.slice();
    const mono = packet.right === packet.left;
    const transfer: Transferable[] = [leftCopy.buffer];
    if (!mono) transfer.push(rightCopy.buffer);
    worklet.port.postMessage(
      {
        type: "audio",
        left: leftCopy.buffer,
        right: mono ? null : rightCopy.buffer,
      },
      transfer,
    );
  }
  function sendAudio(packet: AudioPacket) {
    audioBufferedEnd = Math.max(
      audioBufferedEnd,
      packet.timestamp + packet.frames / packet.sampleRate,
    );
    if (!workletReady) {
      pendingAudio.push(packet);
      return;
    }
    postAudio(packet);
  }
  function flushPendingAudio() {
    const list = pendingAudio.splice(0);
    for (const packet of list) postAudio(packet);
  }

  function onWorkletMessage(event: MessageEvent) {
    const message = event.data as {
      type?: string;
      time?: number;
      buffered?: number;
    };
    if (message?.type !== "clock" || disposed) return;
    workletBuffer = message.buffered || 0;
    const next = Math.max(0, message.time || 0);
    clock = next;
    if (Math.abs(clock - lastWorkerClock) > 0.05) {
      lastWorkerClock = clock;
      worker?.postMessage({ type: "clock", time: clock });
    }
    if (!resume && clock > 0) position.current = clock;
    const now = performance.now();
    if (now - lastUiTime > 200) {
      lastUiTime = now;
      events.time(clock);
      if (requested && Date.now() - lastSave > 5000) save();
    }
    presentDue();
    checkEnd();
  }

  async function ensureAudio() {
    if (disposed) throw errorNamed("AbortError");
    let resumePromise: Promise<void> | null = null;
    if (!audioContext) {
      if (ua && !ua.hasBeenActive) throw errorNamed("NotAllowedError");
      try {
        audioContext = new AudioContext({
          sampleRate: audioMeta.sampleRate,
          latencyHint: "playback",
        });
      } catch {
        audioContext = new AudioContext({ latencyHint: "playback" });
      }
      const context = audioContext;
      // Resume synchronously inside the user gesture before any await.
      if (context.state !== "running")
        resumePromise = context.resume().catch(() => {});
      if (!workletUrl) {
        workletUrl = URL.createObjectURL(
          new Blob([WORKLET], { type: "application/javascript" }),
        );
      }
      await context.audioWorklet.addModule(workletUrl);
      if (disposed) {
        void context.close().catch(() => {});
        throw errorNamed("AbortError");
      }
      worklet = new AudioWorkletNode(context, "teslos-raster-audio", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
        processorOptions: { startTime: clock },
      });
      gain = context.createGain();
      gain.gain.value = muted ? 0 : volume;
      worklet.connect(gain);
      gain.connect(context.destination);
      worklet.port.onmessage = onWorkletMessage;
      workletReady = true;
      worklet.port.postMessage({ type: "rate", value: playbackRate });
      flushPendingAudio();
    }
    const state = () => audioContext?.state;
    if (state() !== "running" && !resumePromise) {
      if (ua && !ua.hasBeenActive) throw errorNamed("NotAllowedError");
      try {
        resumePromise = audioContext!.resume().catch(() => {});
      } catch {
        resumePromise = Promise.resolve();
      }
    }
    if (resumePromise) await resumePromise;
    if (state() !== "running") throw errorNamed("NotAllowedError");
  }

  async function play() {
    if (!ready || disposed) return;
    if (completed) {
      completed = false;
      finished = false;
    }
    const id = ++generation;
    requested = true;
    wantPlay = true;
    lastUiTime = 0;
    events.blocked(false);
    try {
      await ensureAudio();
      if (disposed || id !== generation) return;
      blocked = false;
      events.blocked(false);
      events.playing(true);
      worklet?.port.postMessage({ type: "play" });
      ensureTick();
    } catch (error) {
      if (disposed || id !== generation) return;
      if (
        error instanceof Error &&
        (error.name === "NotAllowedError" || error.name === "AbortError")
      ) {
        requested = false;
        blocked = true;
        events.playing(false);
        events.waiting(false);
        events.blocked(true);
        return;
      }
      fail(error);
    }
  }

  function toggle() {
    if (!ready || disposed) return;
    if (requested && !blocked) pause();
    else {
      blocked = false;
      void play();
    }
  }
  function seek(t: number) {
    if (!duration || disposed) return;
    const target = Math.max(
      0,
      Math.min(t, Math.max(0, duration - 0.05)),
    );
    save();
    completed = false;
    finished = false;
    clock = target;
    if (!resume) position.current = target;
    lastWorkerClock = target - 1;
    lastUiTime = 0;
    events.time(target);
    startWorker(target);
  }

  function startWorker(startAt: number) {
    workerGeneration++;
    const current = workerGeneration;
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      worker = null;
    }
    for (const entry of frames) entry.frame.close();
    frames.length = 0;
    pendingAudio.length = 0;
    workerEnded = false;
    workletBuffer = 0;
    resampler = null;
    audioBufferedEnd = startAt;
    clock = startAt;
    lastWorkerClock = startAt - 1;
    if (worklet && workletReady)
      worklet.port.postMessage({ type: "reset", time: startAt });
    let next: Worker;
    try {
      next = new Worker(new URL("./raster-worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      events.error(
        "Prohlížeč nepodporuje přehrávání YouTube videa. Vyberte jinou verzi zdroje.",
      );
      return;
    }
    worker = next;
    next.onmessage = (event: MessageEvent) => {
      if (disposed || current !== workerGeneration) return;
      const message = event.data;
      if (!message) return;
      if (message.type === "meta") {
        duration = Math.max(duration, message.duration || 0);
        videoWidth = message.video?.width || 0;
        videoHeight = message.video?.height || 0;
        if (message.audio?.sampleRate)
          audioMeta = {
            sampleRate: message.audio.sampleRate,
            channels: message.audio.channels || 2,
          };
        events.duration(duration);
        events.seekable(!!duration);
        events.progress(0.3);
        ready = true;
        if (wantPlay) void play();
        else {
          events.waiting(false);
          events.playing(false);
          events.time(clock);
        }
      } else if (message.type === "video" && message.frame) {
        const frame = message.frame as VideoFrame;
        const entry = {
          frame,
          timestamp: frame.timestamp / 1_000_000,
        };
        if (
          frames.length &&
          frames[frames.length - 1].timestamp > entry.timestamp
        ) {
          frames.push(entry);
          frames.sort((a, b) => a.timestamp - b.timestamp);
        } else frames.push(entry);
        if (requested && entry.timestamp <= clock + 0.045) presentDue();
      } else if (message.type === "audio") {
        const raw = message as {
          left: ArrayBuffer;
          right: ArrayBuffer | null;
          timestamp: number;
          sampleRate: number;
          frames: number;
        };
        const left = new Float32Array(raw.left);
        const right = raw.right ? new Float32Array(raw.right) : left;
        sendAudio({
          left,
          right,
          timestamp: raw.timestamp,
          sampleRate: raw.sampleRate,
          frames: raw.frames,
        });
      } else if (message.type === "progress") {
        if (!firstFrame)
          events.progress(0.15 + Math.min(1, message.value || 0) * 0.7);
      } else if (message.type === "end") {
        workerEnded = true;
        checkEnd();
      } else if (message.type === "error") {
        fail(new Error(message.message || "raster"));
      }
    };
    next.onerror = () => {
      if (disposed || current !== workerGeneration) return;
      fail(new Error("worker"));
    };
    if (raster.kind === "hls") {
      next.postMessage({
        type: "start",
        mode: "hls",
        masterUrl: raster.masterUrl,
        duration: raster.duration || 0,
        startAt,
      });
    } else {
      next.postMessage({
        type: "start",
        video: raster.video,
        audio: raster.audio,
        duration: raster.duration,
        startAt,
      });
    }
  }

  const timer = setInterval(() => {
    if (disposed) return;
    const now = performance.now();
    const fps = Math.round(
      ((presented - lastPresented) * 1000) / Math.max(1, now - lastStats),
    );
    lastStats = now;
    lastPresented = presented;
    if (videoWidth)
      events.stats(
        videoWidth +
          "×" +
          videoHeight +
          " · " +
          fps +
          " fps · vynecháno " +
          dropped +
          " · zásoba " +
          Math.max(0, audioBufferedEnd - clock).toFixed(1) +
          " s",
      );
    if (now - lastLog > 10000) {
      lastLog = now;
      logCounts();
    }
  }, 1000);

  window.addEventListener("pagehide", () => save(), { signal });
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
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        seek(clock + (e.key === "ArrowLeft" ? -10 : 10));
      }
    },
    { signal },
  );

  events.waiting(true);
  events.progress(0.05);
  const initialStart = resume;
  if (initialStart > 0) events.time(initialStart);
  resume = 0;
  startWorker(initialStart);

  return {
    dispose,
    toggle,
    seek,
    mute(value: boolean) {
      muted = value;
      if (gain) gain.gain.value = muted ? 0 : volume;
    },
    volume(value: number) {
      volume = value;
      muted = value === 0;
      if (gain) gain.gain.value = muted ? 0 : volume;
    },
    speed(value: number) {
      playbackRate = Math.max(0.25, Math.min(4, value || 1));
      worklet?.port.postMessage({ type: "rate", value: playbackRate });
    },
    audio() {},
    subtitle() {},
  };
}
