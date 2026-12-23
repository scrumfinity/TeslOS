import {
  createFile,
  DataStream,
  Endianness,
  MP4BoxBuffer,
  type ISOFile,
  type Movie,
  type Sample,
  type Track,
} from "mp4box";

const scope = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
};

type RasterTrack = { url: string; size: number; itag: number };
type HlsTrack = { playlistUrl: string };
type StreamSource = RasterTrack | HlsTrack;
type StartMessage = {
  type: "start";
  mode?: "range" | "hls";
  masterUrl?: string;
  video?: RasterTrack;
  audio?: RasterTrack;
  duration: number;
  startAt?: number;
};
type ClockMessage = { type: "clock"; time: number };
type Incoming = StartMessage | ClockMessage;
type Kind = "video" | "audio";

const CHUNK = 512 * 1024;
const rates = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000,
  11025, 8000, 7350,
];

function aacDescription(sampleRate: number, channels: number) {
  const index = rates.indexOf(sampleRate);
  if (index < 0) return undefined;
  const value = (2 << 11) | (index << 7) | ((channels & 7) << 3);
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

function videoDescription(file: ISOFile, id: number) {
  try {
    const trak = file.getTrackById(id);
    const entry = trak.mdia.minf.stbl.stsd.entries[0] as unknown as {
      avcC?: { write(stream: DataStream): void };
      hvcC?: { write(stream: DataStream): void };
    };
    const box = entry.avcC ?? entry.hvcC;
    if (!box) return undefined;
    const stream = new DataStream(0, 0, Endianness.BIG_ENDIAN);
    box.write(stream);
    const bytes = new Uint8Array(stream.buffer);
    return bytes.slice(8);
  } catch {
    return undefined;
  }
}

function trackInfo(file: ISOFile, kind: Kind, info: Movie) {
  const track = kind === "video" ? info.videoTracks[0] : info.audioTracks[0];
  if (!track) throw Error("Missing " + kind + " track");
  return track;
}

function firstMoofOffset(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 8 <= bytes.byteLength) {
    let size = view.getUint32(offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    let header = 8;
    if (size === 1) {
      if (offset + 16 > bytes.byteLength) return -1;
      size = Number(view.getBigUint64(offset + 8));
      header = 16;
    }
    if (type === "moof") return offset;
    if (size < header || size === 0 || offset + size > bytes.byteLength)
      return -1;
    offset += size;
  }
  return -1;
}

type SidxBox = {
  start?: number;
  size?: number;
  earliest_presentation_time?: number;
  timescale: number;
  first_offset?: number;
  references: {
    reference_type?: number;
    referenced_size: number;
    subsegment_duration: number;
  }[];
};

function seekSegmentOffset(sidx: SidxBox, target: number) {
  const base =
    (sidx.start ?? 0) + (sidx.size ?? 0) + (sidx.first_offset ?? 0);
  let elapsed =
    (sidx.earliest_presentation_time ?? 0) / (sidx.timescale || 1);
  let offset = base;
  for (const ref of sidx.references) {
    const duration = ref.subsegment_duration / (sidx.timescale || 1);
    if ((ref.reference_type ?? 0) === 0 && elapsed + duration >= target)
      return offset;
    elapsed += duration;
    offset += ref.referenced_size;
  }
  return null;
}

function parseMasterPlaylist(text: string, baseUrl: string) {
  let audio: string | undefined;
  let video: string | undefined;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/.test(line)) {
      const match = /URI="([^"]+)"/.exec(line);
      if (match && !audio) audio = new URL(match[1], baseUrl).href;
    } else if (line.startsWith("#EXT-X-STREAM-INF")) {
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (next && !next.startsWith("#")) {
          video = new URL(next, baseUrl).href;
          break;
        }
      }
    }
  }
  return { audio, video };
}

type HlsSegment = { url: string; duration: number; start: number };
function parseMediaPlaylist(text: string, baseUrl: string) {
  let init: string | null = null;
  const segments: HlsSegment[] = [];
  let pending = 0;
  let time = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-MAP:")) {
      const match = /URI="([^"]+)"/.exec(line);
      if (match) init = new URL(match[1], baseUrl).href;
    } else if (line.startsWith("#EXTINF:")) {
      pending = Number(line.slice(8).split(",")[0]) || 0;
    } else if (!line.startsWith("#")) {
      segments.push({
        url: new URL(line, baseUrl).href,
        duration: pending,
        start: time,
      });
      time += pending;
      pending = 0;
    }
  }
  return { init, segments, duration: time };
}

type Metadata = {
  video: { width: number; height: number; codec: string };
  audio: { sampleRate: number; channels: number; codec: string };
};

class RasterSession {
  private stopped = false;
  private clock: number;
  private startAt: number;
  private waiters: (() => void)[] = [];
  private video: Stream | null = null;
  private audio: Stream | null = null;
  private duration: number;
  private readyKinds = new Set<Kind>();
  private meta: Partial<Metadata> = {};
  private ends = 0;
  private progress = { video: 0, audio: 0 };
  private lastProgress = -1;
  private failed = false;

  constructor(private startMessage: StartMessage) {
    this.startAt = Math.max(0, Number(startMessage.startAt) || 0);
    this.clock = this.startAt;
    this.duration = Math.max(0, Number(startMessage.duration) || 0);
    if (startMessage.mode !== "hls" && startMessage.video && startMessage.audio) {
      this.video = new Stream(this, "video", startMessage.video, 10, 2);
      this.audio = new Stream(this, "audio", startMessage.audio, 24, 3);
    }
  }

  get seekStart() {
    return this.startAt;
  }

  run() {
    if (this.startMessage.mode === "hls") {
      void this.startHls();
      return;
    }
    this.video?.start();
    this.audio?.start();
  }

  private async startHls() {
    try {
      const masterUrl = this.startMessage.masterUrl;
      if (!masterUrl) throw Error("Missing HLS master playlist");
      const text = await this.loadText(masterUrl);
      if (this.stopped) return;
      const master = parseMasterPlaylist(text, masterUrl);
      if (!master.video || !master.audio)
        throw Error("HLS master playlist missing tracks");
      this.video = new Stream(
        this,
        "video",
        { playlistUrl: master.video },
        10,
        2,
      );
      this.audio = new Stream(
        this,
        "audio",
        { playlistUrl: master.audio },
        24,
        3,
      );
      this.video.start();
      this.audio.start();
    } catch (error) {
      this.fail(error);
    }
  }

  private async loadText(url: string) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(60000),
        });
        if (!response.ok) throw Error("playlist " + response.status);
        return await response.text();
      } catch (error) {
        lastError = error;
        if (this.stopped) break;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    throw lastError;
  }

  stop() {
    this.stopped = true;
    this.video?.stop();
    this.audio?.stop();
    this.wake();
  }

  get isStopped() {
    return this.stopped;
  }

  get currentClock() {
    return this.clock;
  }

  setDuration(value: number) {
    if (Number.isFinite(value) && value > this.duration) this.duration = value;
  }

  setClock(time: number) {
    if (this.stopped || !Number.isFinite(time)) return;
    if (time >= this.clock) this.clock = time;
    this.wake();
    this.video?.pump();
    this.audio?.pump();
  }

  wake() {
    const list = this.waiters;
    this.waiters = [];
    for (const fn of list) fn();
  }

  wait(condition: () => boolean) {
    if (condition() || this.stopped) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const check = () => {
        if (condition() || this.stopped) resolve();
        else this.waiters.push(check);
      };
      this.waiters.push(check);
    });
  }

  trackReady(
    kind: Kind,
    track: Track,
    video?: { width: number; height: number },
    audio?: { sampleRate: number; channels: number },
  ) {
    if (this.stopped) return;
    this.readyKinds.add(kind);
    if (kind === "video" && video) {
      this.meta.video = {
        width: video.width,
        height: video.height,
        codec: track.codec,
      };
    }
    if (kind === "audio" && audio) {
      this.meta.audio = {
        sampleRate: audio.sampleRate,
        channels: audio.channels,
        codec: track.codec,
      };
    }
    if (this.readyKinds.size === 2 && this.meta.video && this.meta.audio) {
      scope.postMessage({
        type: "meta",
        duration: this.duration,
        video: this.meta.video,
        audio: this.meta.audio,
      });
    }
  }

  streamProgress(kind: Kind, value: number) {
    if (this.stopped) return;
    this.progress[kind] = Math.max(this.progress[kind], Math.min(1, value));
    const combined = (this.progress.video + this.progress.audio) / 2;
    if (combined - this.lastProgress >= 0.02) {
      this.lastProgress = combined;
      scope.postMessage({ type: "progress", value: combined });
    }
  }

  videoFrame(frame: VideoFrame) {
    if (this.stopped) {
      frame.close();
      return;
    }
    scope.postMessage({ type: "video", frame }, [frame]);
  }

  audioData(
    left: Float32Array,
    right: Float32Array | null,
    timestamp: number,
    sampleRate: number,
    frames: number,
  ) {
    if (this.stopped) return;
    const message: Record<string, unknown> = {
      type: "audio",
      left: left.buffer,
      right: right ? right.buffer : null,
      timestamp,
      sampleRate,
      frames,
    };
    const transfer: Transferable[] = [left.buffer];
    if (right) transfer.push(right.buffer);
    scope.postMessage(message, transfer);
  }

  decoderFlushed() {
    if (this.stopped) return;
    this.ends++;
    if (this.ends >= 2) scope.postMessage({ type: "end" });
  }

  fail(error: unknown) {
    if (this.failed || this.stopped) return;
    this.failed = true;
    let message = "decode";
    if (error instanceof Error) message = error.message || error.name;
    else if (typeof error === "string") message = error;
    scope.postMessage({ type: "error", message });
    this.stop();
  }
}

class Stream {
  private file = createFile();
  private track?: Track;
  private decoder?: VideoDecoder | AudioDecoder;
  private queue: Sample[] = [];
  private fetchingDone = false;
  private flushed = false;
  private fetching = false;
  private lastQueued = 0;
  private fetched = 0;
  private total = 0;
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private startAt: number;
  private sidx: SidxBox | null = null;

  constructor(
    private session: RasterSession,
    private kind: Kind,
    private source: StreamSource,
    private maxAheadFetch: number,
    private maxAheadDecode: number,
  ) {
    this.startAt = session.seekStart;
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.file.onReady = (info) => {
      try {
        this.setup(info);
      } catch (error) {
        this.session.fail(error);
      }
    };
    this.file.onError = (_module, message) => {
      this.session.fail(message || "demux");
    };
    (this.file as unknown as { onSidx?: (box: SidxBox) => void }).onSidx = (
      box,
    ) => {
      this.sidx = box;
    };
    this.file.onSamples = (_id, _user, samples) => {
      if (this.session.isStopped) return;
      for (const sample of samples) this.queue.push(sample);
      const last = samples.at(-1);
      if (last)
        this.lastQueued = Math.max(
          this.lastQueued,
          last.cts / (last.timescale || 1),
        );
      this.pump();
    };
    void this.fetch();
  }

  stop() {
    try {
      this.decoder?.close();
    } catch {}
    if (this.pumpTimer) clearTimeout(this.pumpTimer);
    this.queue = [];
  }

  private setup(info: Movie) {
    const track = trackInfo(this.file, this.kind, info);
    this.track = track;
    this.total = "size" in this.source ? this.source.size : 0;
    if (this.kind === "video") {
      const description = videoDescription(this.file, track.id);
      const width = track.video?.width || 0;
      const height = track.video?.height || 0;
      const decoder = new VideoDecoder({
        output: (frame) => {
          if (frame.timestamp / 1_000_000 < this.startAt - 0.001) {
            frame.close();
            return;
          }
          this.session.videoFrame(frame);
        },
        error: (error) => this.session.fail(error),
      });
      decoder.configure({
        codec: track.codec,
        codedWidth: width || undefined,
        codedHeight: height || undefined,
        description,
      });
      this.decoder = decoder;
      this.session.trackReady(this.kind, track, { width, height });
    } else {
      const sampleRate = track.audio?.sample_rate || 48000;
      const channels = Math.max(
        1,
        Math.min(2, track.audio?.channel_count || 2),
      );
      const codec = /^mp4a\.40\./.test(track.codec)
        ? track.codec
        : "mp4a.40.2";
      const decoder = new AudioDecoder({
        output: (data) => this.audioOutput(data),
        error: (error) => this.session.fail(error),
      });
      decoder.configure({
        codec,
        sampleRate,
        numberOfChannels: channels,
        description: aacDescription(sampleRate, channels),
      });
      this.decoder = decoder;
      this.session.trackReady(this.kind, track, undefined, {
        sampleRate,
        channels,
      });
    }
    this.file.setExtractionOptions(track.id, null, {
      nbSamples: this.kind === "video" ? 12 : 32,
    });
    this.file.start();
    this.pump();
  }

  private audioOutput(data: AudioData) {
    try {
      if (this.session.isStopped) {
        data.close();
        return;
      }
      let frames = data.numberOfFrames;
      const channels = Math.min(2, data.numberOfChannels);
      let left = new Float32Array(frames);
      data.copyTo(left, { planeIndex: 0, format: "f32-planar" });
      let right: Float32Array | null = null;
      if (channels > 1) {
        right = new Float32Array(frames);
        data.copyTo(right, { planeIndex: 1, format: "f32-planar" });
      }
      let timestamp = data.timestamp / 1_000_000;
      const sampleRate = data.sampleRate;
      data.close();
      if (timestamp < this.startAt - 0.001) {
        const drop = Math.min(
          frames,
          Math.round((this.startAt - timestamp) * sampleRate),
        );
        if (drop >= frames) return;
        if (drop > 0) {
          left = left.slice(drop);
          right = right ? right.slice(drop) : null;
          frames -= drop;
          timestamp += drop / sampleRate;
        }
      }
      this.session.audioData(left, right, timestamp, sampleRate, frames);
    } catch (error) {
      try {
        data.close();
      } catch {}
      this.session.fail(error);
    }
  }

  private appendBuffer(bytes: Uint8Array, fileStart: number) {
    const copy = bytes.slice();
    this.file.appendBuffer(
      MP4BoxBuffer.fromArrayBuffer(copy.buffer, fileStart),
    );
  }

  private async fetch() {
    if (this.fetching) return;
    this.fetching = true;
    if ("playlistUrl" in this.source) {
      try {
        await this.fetchHls(this.source.playlistUrl);
      } catch (error) {
        if (!this.session.isStopped) this.session.fail(error);
      }
      return;
    }
    try {
      const source = this.source;
      let fetchOffset = 0;
      let parseOffset = 0;
      let jumpChecked = this.startAt <= 2;
      while (!this.session.isStopped) {
        await this.session.wait(
          () =>
            this.lastQueued <= this.session.currentClock + this.maxAheadFetch,
        );
        if (this.session.isStopped) return;
        const requestStart = fetchOffset;
        let requestEnd = requestStart + CHUNK - 1;
        if (!jumpChecked)
          requestEnd = Math.max(requestEnd, 1024 * 1024 - 1);
        if (this.total > 0) requestEnd = Math.min(requestEnd, this.total - 1);
        if (requestEnd < requestStart) break;
        const requestedLength = requestEnd - requestStart + 1;
        const response = await fetch(source.url, {
          headers: { Range: `bytes=${requestStart}-${requestEnd}` },
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok && response.status !== 206)
          throw Error("stream " + response.status);
        const range = response.headers.get("content-range");
        let chunkTotal = 0;
        if (range) {
          const match = /\/(\d+)$/.exec(range);
          if (match) chunkTotal = Number(match[1]);
        } else if (response.status === 200) {
          const length = Number(response.headers.get("content-length"));
          if (Number.isFinite(length)) chunkTotal = length;
        }
        if (chunkTotal) this.total = chunkTotal;
        const buffer = await response.arrayBuffer();
        if (this.session.isStopped) return;
        const bytes = new Uint8Array(buffer);
        if (!bytes.byteLength) break;
        const fellShort =
          response.status === 200 || bytes.byteLength < requestedLength;
        if (!jumpChecked) {
          jumpChecked = true;
          const moof = firstMoofOffset(bytes);
          if (moof > 0) {
            this.appendBuffer(bytes.subarray(0, moof), 0);
            parseOffset = moof;
            const target = this.sidx
              ? seekSegmentOffset(this.sidx, this.startAt)
              : null;
            if (target !== null && (this.total === 0 || target < this.total)) {
              fetchOffset = target;
              this.fetched = fetchOffset;
              if (this.total > 0)
                this.session.streamProgress(
                  this.kind,
                  fetchOffset / this.total,
                );
              continue;
            }
            this.appendBuffer(bytes.subarray(moof), parseOffset);
            parseOffset += bytes.byteLength - moof;
            fetchOffset = requestStart + bytes.byteLength;
          } else {
            this.appendBuffer(bytes, 0);
            parseOffset = bytes.byteLength;
            fetchOffset = requestStart + bytes.byteLength;
          }
        } else {
          this.appendBuffer(bytes, parseOffset);
          parseOffset += bytes.byteLength;
          fetchOffset = requestStart + bytes.byteLength;
        }
        this.fetched = fetchOffset;
        if (this.total > 0)
          this.session.streamProgress(this.kind, fetchOffset / this.total);
        if (fellShort) break;
        if (this.total > 0 && fetchOffset >= this.total) break;
        if (!this.total && source.size > 0 && fetchOffset >= source.size)
          break;
      }
      this.fetchingDone = true;
      if (!this.session.isStopped) {
        this.file.flush();
        if (this.total > 0) this.session.streamProgress(this.kind, 1);
        this.pump();
      }
    } catch (error) {
      if (!this.session.isStopped) this.session.fail(error);
    }
  }

  private async fetchHls(playlistUrl: string) {
    const playlistText = await this.loadText(playlistUrl);
    if (this.session.isStopped) return;
    const playlist = parseMediaPlaylist(playlistText, playlistUrl);
    this.session.setDuration(playlist.duration);
    if (!playlist.init) throw Error("Missing HLS init segment");
    if (!playlist.segments.length) throw Error("Empty HLS playlist");
    let startIndex = 0;
    if (this.startAt > 2) {
      for (let i = 0; i < playlist.segments.length; i++) {
        const segment = playlist.segments[i];
        if (segment.start + segment.duration > this.startAt) {
          startIndex = i;
          break;
        }
      }
    }
    let parseOffset = 0;
    const init = await this.loadBytes(playlist.init);
    if (this.session.isStopped) return;
    this.appendBuffer(init, parseOffset);
    parseOffset += init.byteLength;
    for (let i = startIndex; i < playlist.segments.length; i++) {
      await this.session.wait(
        () =>
          this.lastQueued <= this.session.currentClock + this.maxAheadFetch,
      );
      if (this.session.isStopped) return;
      const segment = playlist.segments[i];
      const bytes = await this.loadBytes(segment.url);
      if (this.session.isStopped) return;
      this.appendBuffer(bytes, parseOffset);
      parseOffset += bytes.byteLength;
      if (playlist.duration > 0)
        this.session.streamProgress(
          this.kind,
          Math.min(1, (segment.start + segment.duration) / playlist.duration),
        );
    }
    this.fetchingDone = true;
    if (!this.session.isStopped) {
      this.file.flush();
      this.session.streamProgress(this.kind, 1);
      this.pump();
    }
  }

  private async loadText(url: string) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(60000),
        });
        if (!response.ok) throw Error("playlist " + response.status);
        return await response.text();
      } catch (error) {
        lastError = error;
        if (this.session.isStopped) break;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    throw lastError;
  }

  private async loadBytes(url: string) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(60000),
        });
        if (!response.ok) throw Error("segment " + response.status);
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        lastError = error;
        if (this.session.isStopped) break;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    throw lastError;
  }

  pump() {
    if (this.session.isStopped) return;
    const decoder = this.decoder;
    if (!decoder || decoder.state !== "configured") return;
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    const clock = this.session.currentClock;
    while (
      this.queue.length &&
      (decoder as unknown as { decodeQueueSize: number }).decodeQueueSize < 12
    ) {
      const sample = this.queue[0];
      const time = sample.cts / (sample.timescale || 1);
      if (time > clock + this.maxAheadDecode) break;
      this.queue.shift();
      const data = sample.data;
      if (!data) continue;
      const timestamp = Math.round((time * 1_000_000) || 0);
      const duration =
        sample.duration > 0
          ? Math.round(sample.duration / (sample.timescale || 1) * 1_000_000)
          : undefined;
      try {
        if (this.kind === "video") {
          (decoder as VideoDecoder).decode(
            new EncodedVideoChunk({
              type: sample.is_sync ? "key" : "delta",
              timestamp,
              duration,
              data,
            }),
          );
        } else {
          (decoder as AudioDecoder).decode(
            new EncodedAudioChunk({
              type: sample.is_sync ? "key" : "delta",
              timestamp,
              duration,
              data,
            }),
          );
        }
      } catch (error) {
        this.session.fail(error);
        return;
      }
    }
    if (this.queue.length) {
      const queue = (decoder as unknown as { decodeQueueSize: number })
        .decodeQueueSize;
      const waitingForClock =
        this.queue.length > 0 &&
        this.queue[0].cts / (this.queue[0].timescale || 1) >
          clock + this.maxAheadDecode;
      if (queue >= 12 || !waitingForClock)
        this.pumpTimer = setTimeout(() => this.pump(), 15);
    } else if (this.fetchingDone && !this.flushed) {
      this.flushed = true;
      try {
        decoder
          .flush()
          .then(() => this.session.decoderFlushed())
          .catch((error) => this.session.fail(error));
      } catch (error) {
        this.session.fail(error);
      }
    }
  }
}

let session: RasterSession | null = null;

scope.onmessage = (event: MessageEvent<Incoming>) => {
  const message = event.data;
  if (!message) return;
  if (message.type === "start") {
    session?.stop();
    session = new RasterSession(message);
    session.run();
  } else if (message.type === "clock") {
    session?.setClock(message.time);
  }
};
