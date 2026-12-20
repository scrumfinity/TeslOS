import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  ChevronLeft,
  ExternalLink,
  FileVideo,
} from "lucide-react";
import { PlayerOptions } from "./player-options";
import {
  playbackUrl,
  captionText,
  NoAudioError,
  type Caption,
} from "@/lib/playback";
import type Hls from "hls.js";
import type { Source, CanvasSource } from "@/lib/media";
import { releaseFor } from "@/lib/open-movies";

function isCanvas(source: Source): source is CanvasSource {
  return Boolean(source.video);
}
const clock = (time: number) =>
  [Math.floor(time / 3600), Math.floor(time / 60) % 60, Math.floor(time) % 60]
    .slice(time >= 3600 ? 0 : 1)
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export function Fullscreen() {
  return (
    <button
      aria-label="Celá obrazovka"
      onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      }}
    >
      <Maximize />
    </button>
  );
}
export function Player({
  source,
  close,
  chooseFile,
}: {
  source: CanvasSource | (Source & { yt: string });
  chooseFile: () => void;
  close: () => void;
}) {
  const [retry, setRetry] = useState(0);
  const [convert, setConvert] = useState(false);
  const retryPosition = useRef<number | undefined>(undefined);
  const [idle, setIdle] = useState(false);
  const [pinned, setPinned] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function wake() {
    if (timer.current) clearTimeout(timer.current);
    setIdle(false);
    timer.current = setTimeout(() => setIdle(true), 3000);
  }
  useEffect(() => {
    timer.current = setTimeout(() => setIdle(true), 3000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const release = source.yt && releaseFor(source.yt);
  return (
    <section
      className={
        "player" +
        (isCanvas(source) ? " cinema" : "") +
        (idle && !pinned ? " idle" : "")
      }
      onPointerMove={wake}
      onPointerDown={wake}
      onKeyDown={wake}
      onFocus={wake}
    >
      <div className="bar">
        <button aria-label="Zavřít video" onClick={close}>
          <ChevronLeft />
        </button>
        <strong>{source.title}</strong>
        {release && (
          <a
            className="credit"
            href={
              source.video === release.video
                ? release.credit
                : "https://video.blender.org/videos/watch/" + release.blenderId
            }
            target="_blank"
            rel="noreferrer"
            title="Blender Foundation"
          >
            CC {release.license.replace("/", " ").toUpperCase()}
          </a>
        )}
        {!source.video && (
          <button
            aria-label="Vybrat zdroj pro canvas"
            title="Vybrat zdroj pro canvas"
            onClick={chooseFile}
          >
            <FileVideo size={18} />
          </button>
        )}
        {source.yt && !source.video && (
          <a
            aria-label="Otevřít na YouTube"
            href={"https://www.youtube.com/watch?v=" + source.yt}
            target="_blank"
            rel="noreferrer"
          >
            YouTube <ExternalLink size={17} />
          </a>
        )}
        <Fullscreen />
      </div>
      {isCanvas(source) ? (
        <CanvasPlayer
          key={retry}
          source={source}
          position={retryPosition}
          force={convert}
          pinned={setPinned}
          retry={(transcode) => {
            setIdle(false);
            setConvert(transcode);
            setRetry((x) => x + 1);
          }}
        />
      ) : (
        <iframe
          className="youtube-player"
          title={source.title}
          src={
            "https://www.youtube.com/embed/" +
            source.yt +
            "?autoplay=1&playsinline=1"
          }
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      )}
    </section>
  );
}
function CanvasPlayer({
  source,
  position,
  force,
  retry,
  pinned,
}: {
  source: CanvasSource;
  position: React.RefObject<number | undefined>;
  force: boolean;
  retry: (transcode: boolean) => void;
  pinned: (show: boolean) => void;
}) {
  const [volume, setVolume] = useState(1);
  const [fit, setFit] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [menu, setMenu] = useState(false);
  const [tracks, setTracks] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const [subtitles, setSubtitles] = useState<string[]>([]);
  const [cues, setCues] = useState<Caption[]>([]);
  const [progress, setProgress] = useState(0.04);
  const [logoFailed, hideLogo] = useState(false);
  const sound = useRef<Hls | null>(null),
    picture = useRef<Hls | null>(null);
  const rate = useRef(1);
  const canConvert =
    !force &&
    !source.audio &&
    !!(source.service || source.video.startsWith("https://"));

  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false),
    [muted, setMuted] = useState(false),
    [waiting, setWaiting] = useState(true);
  const [error, setError] = useState(""),
    [duration, setDuration] = useState(0),
    [time, setTime] = useState(0);
  const [seekable, setSeekable] = useState(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    pinned(menu || !playing || waiting || !!error);
  }, [pinned, menu, playing, waiting, error]);
  const toggle = useRef(() => {}),
    seek = useRef<(value: number) => void>(() => {});
  useEffect(() => {
    const v = video.current!,
      a = audio.current!,
      c = canvas.current!,
      ctx = c.getContext("2d", { alpha: false })!;
    const ctrl = new AbortController();
    a.muted = false;
    v.muted = true;
    let active = true,
      wanted = false,
      frame = 0,
      attempt = 0;
    const hasCallback = typeof v.requestVideoFrameCallback === "function";
    let lastCorrection = 0;
    let lastProgress = Date.now(),
      lastTime = 0;
    let resumeAt = position.current ?? source.resumeAt ?? 0;
    let lastSave = 0,
      completed = false;
    function savePosition() {
      if (
        !source.onProgress ||
        completed ||
        resumeAt > 0 ||
        !Number.isFinite(v.duration) ||
        v.duration <= 0 ||
        a.currentTime < 0.5 ||
        v.error ||
        a.error
      )
        return;
      completed = v.ended || a.ended || a.currentTime >= v.duration;
      source.onProgress(a.currentTime, v.duration, completed);
      lastSave = Date.now();
    }
    function pause() {
      savePosition();
      wanted = false;
      attempt++;
      a.pause();
      v.pause();
      setPlaying(false);
      setWaiting(false);
    }
    function fail() {
      if (!active) return;
      pause();
      setError(
        "Zdroj se nepodařilo přehrát. Zkontrolujte formát, zvukovou stopu a povolení CORS.",
      );
    }
    function draw() {
      if (!v.videoWidth || v.readyState < 2) return;
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
        c.width = v.videoWidth;
        c.height = v.videoHeight;
      }
      ctx.drawImage(v, 0, 0);
    }
    function tick() {
      if (!active) return;
      draw();
      if (hasCallback) frame = v.requestVideoFrameCallback(tick);
      else frame = requestAnimationFrame(tick);
    }
    function sync() {
      if (wanted) {
        if (v.currentTime !== lastTime) {
          lastTime = v.currentTime;
          lastProgress = Date.now();
        } else if (Date.now() - lastProgress > 30000) {
          fail();
          return;
        }
      }
      const canSeek =
        Number.isFinite(v.duration) &&
        [v, a].every(
          (m) => m.seekable.length && m.seekable.end(m.seekable.length - 1) > 0,
        );
      setSeekable(canSeek);
      if (resumeAt > 0 && canSeek) {
        const position = resumeAt;
        resumeAt = 0;
        if (position < v.duration && position < a.duration)
          seek.current(position);
      }
      if (!wanted) return;
      if (v.seeking || a.seeking) {
        if (v.seeking && !a.seeking) a.pause();
        if (a.seeking && !v.seeking) v.pause();
        return;
      }
      if (v.ended || a.ended) {
        pause();
        return;
      }
      if (a.readyState < 3 || v.readyState < 3) {
        setWaiting(true);
        if (v.readyState < 3) a.pause();
        if (a.readyState < 3) v.pause();
        return;
      }
      setWaiting(false);
      if (Date.now() - lastSave > 5000) savePosition();
      if (v.paused || a.paused) {
        play();
        return;
      }
      const drift = a.currentTime - v.currentTime;
      if (
        canSeek &&
        Math.abs(drift) > 0.14 &&
        Date.now() - lastCorrection > 1000
      ) {
        lastCorrection = Date.now();
        a.pause();
        v.playbackRate = rate.current;
        v.currentTime = a.currentTime;
      } else
        v.playbackRate =
          rate.current *
          (Math.abs(drift) < 0.035 ? 1 : drift > 0 ? 1.05 : 0.95);
    }
    function play() {
      if (!wanted) lastProgress = Date.now();
      const id = ++attempt;
      if (v.ended || a.ended) {
        completed = false;
        v.currentTime = a.currentTime = 0;
      }
      wanted = true;
      setBlocked(false);
      setPlaying(true);
      Promise.all([v.play(), a.play()]).catch((e) => {
        if (!active || id !== attempt || e.name === "AbortError") return;
        if (e.name === "NotAllowedError") {
          pause();
          setBlocked(true);
        } else fail();
      });
    }
    toggle.current = () => (wanted ? pause() : play());
    seek.current = (value) => {
      if (
        !Number.isFinite(v.duration) ||
        ![a, v].every(
          (m) => m.seekable.length && m.seekable.end(m.seekable.length - 1) > 0,
        )
      )
        return;
      const target = Math.min(v.duration, Math.max(value, 0));
      a.currentTime = v.currentTime = target;
      setTime(target);
    };
    v.ondurationchange = v.onloadedmetadata = () => {
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    };
    function updateProgress() {
      const ready = (v.readyState + a.readyState) / 8;
      setProgress(0.15 + ready * 0.85);
    }
    a.onprogress = v.onprogress = a.oncanplay = v.oncanplay = updateProgress;
    v.onseeked = draw;
    v.onloadeddata = draw;
    v.onerror = a.onerror = fail;
    v.onended = a.onended = pause;
    v.onwaiting = a.onwaiting = () => setWaiting(true);
    a.ontimeupdate = () => {
      if (!resumeAt && a.currentTime > 0) position.current = a.currentTime;
      setTime(a.currentTime);
    };
    const cleanup: Array<() => void> = [];
    // Native playback covers progressive media and Safari HLS. On MSE browsers
    // use an independent demuxer for each element; only the audio element is audible.
    async function attach(media: HTMLMediaElement, url: string) {
      if (!/\.m3u8(?:[?#]|$)/i.test(url)) {
        media.src = url;
        return;
      }
      const { default: Hls } = await import("hls.js");
      if (!active) return;
      if (!Hls.isSupported()) {
        if (!media.canPlayType("application/vnd.apple.mpegurl"))
          throw Error("HLS");
        media.src = url;
        return;
      }
      const hls = new Hls({
        maxBufferLength: 20,
        backBufferLength: 10,
        enableWorker: true,
        renderTextTracksNatively: false,
        ...(media === v && (source.service || force)
          ? {
              audioStreamController: undefined,
              audioTrackController: undefined,
            }
          : {}),
      });
      if (media === a) {
        sound.current = hls;
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, data) => {
          setTracks(data.audioTracks.map((t) => t.name || t.lang || "Výchozí"));
        });
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, data) =>
          setSelected(data.id),
        );
      } else {
        picture.current = hls;
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_, data) =>
          setSubtitles(
            data.subtitleTracks.map((t) => t.name || t.lang || "Titulky"),
          ),
        );
        hls.on(Hls.Events.CUES_PARSED, (_, data) => {
          if (data.type !== "subtitles") return;
          const incoming = data.cues.map((c: VTTCue) => ({
            start: c.startTime,
            end: c.endTime,
            text: captionText(c.text || ""),
          }));
          setCues((old) => [...old, ...incoming].slice(-3000));
        });
      }
      cleanup.push(() => hls.destroy());
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) fail();
      });
      hls.attachMedia(media);
      hls.loadSource(url);
    }
    tick();
    async function start() {
      const url = await playbackUrl(source, ctrl.signal, force);
      if (!active) return;
      setProgress(0.15);
      await Promise.all([attach(v, url), attach(a, source.audio || url)]);
      if (active) play();
    }
    start().catch((reason) => {
      if (!active) return;
      if (reason instanceof NoAudioError)
        setError("Zdroj neobsahuje zvukovou stopu. Vyberte jinou verzi.");
      else fail();
    });
    const timer = setInterval(sync, 160);
    function keys(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        toggle.current();
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        seek.current(a.currentTime + (e.key === "ArrowLeft" ? -10 : 10));
    }
    window.addEventListener("keydown", keys);
    window.addEventListener("pagehide", savePosition);
    return () => {
      window.removeEventListener("pagehide", savePosition);
      savePosition();
      active = false;
      ctrl.abort();
      a.onprogress = v.onprogress = a.oncanplay = v.oncanplay = null;
      sound.current = picture.current = null;
      clearInterval(timer);
      window.removeEventListener("keydown", keys);
      if (hasCallback) v.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
      for (const destroy of cleanup) destroy();
      for (const media of [a, v]) {
        media.onerror =
          media.onended =
          media.onwaiting =
          media.ontimeupdate =
            null;
        media.pause();
        media.removeAttribute("src");
        media.load();
      }
    };
  }, [source, force, position]);
  function level(value: number) {
    const a = audio.current!;
    a.muted = value === 0;
    a.volume = value;
    setVolume(value);
    setMuted(a.muted);
  }
  const logo = source.logo && !logoFailed ? source.logo : null;
  useEffect(() => {
    if (!logo) return;
    const img = new Image();
    img.onerror = () => hideLogo(true);
    img.src = logo;
    return () => {
      img.onerror = null;
    };
  }, [logo]);
  const poster = source.artwork;
  return (
    <>
      <video hidden muted playsInline ref={video} crossOrigin="anonymous" />
      <audio hidden ref={audio} crossOrigin="anonymous" />
      <div className="screen">
        <canvas
          ref={canvas}
          style={{ objectFit: fit ? "cover" : "contain" }}
          onClick={() => toggle.current()}
        />
        {error ? (
          <div className="play-error stack">
            <p role="alert">{error}</p>
            {canConvert && (
              <button className="primary" onClick={() => retry(true)}>
                Převést přes Stremio Service
              </button>
            )}
            <button className="soft" onClick={() => retry(false)}>
              Zkusit znovu
            </button>
          </div>
        ) : waiting ? (
          <div
            className="loading-title"
            role="status"
            aria-label="Načítám video"
            style={
              poster && !time
                ? {
                    backgroundImage:
                      "linear-gradient(#0807158f,#0807158f),url(" +
                      JSON.stringify(poster) +
                      ")",
                  }
                : {}
            }
          >
            {logo ? (
              <div
                className="logo-progress"
                style={
                  {
                    "--logo": "url(" + JSON.stringify(logo) + ")",
                  } as React.CSSProperties
                }
              >
                <span
                  style={{
                    clipPath: "inset(0 " + (1 - progress) * 100 + "% 0 0)",
                  }}
                />
              </div>
            ) : (
              <strong>{source.title}</strong>
            )}
            <div className="load-track">
              <span style={{ width: progress * 100 + "%" }} />
            </div>
          </div>
        ) : (
          !playing && (
            <button
              className="center-play"
              aria-label="Spustit"
              onClick={() => toggle.current()}
            >
              <Play size={36} fill="currentColor" />
              {blocked && "Přehrát"}
            </button>
          )
        )}
      </div>
      {!error && (
        <>
          <div className="transport">
            <div className="timeline">
              <span>{clock(time)}</span>
              <input
                aria-label="Pozice"
                type="range"
                min="0"
                max={duration}
                disabled={!duration || !seekable}
                step=".1"
                value={time}
                style={
                  {
                    "--played":
                      (duration ? Math.min(100, (100 * time) / duration) : 0) +
                      "%",
                  } as React.CSSProperties
                }
                onChange={(e) => seek.current(+e.target.value)}
              />
              <span>{duration ? clock(duration) : "--:--"}</span>
            </div>
            <div className="controls">
              <button
                aria-label={playing ? "Pauza" : "Přehrát"}
                onClick={() => toggle.current()}
              >
                {playing ? (
                  <Pause fill="currentColor" />
                ) : (
                  <Play fill="currentColor" />
                )}
              </button>
              <button
                aria-label={muted ? "Zapnout zvuk" : "Ztlumit"}
                onClick={() => {
                  if (!volume) level(1);
                  else {
                    audio.current!.muted = !muted;
                    setMuted(!muted);
                  }
                }}
              >
                {muted ? <VolumeX /> : <Volume2 />}
              </button>
              <input
                type="range"
                aria-label="Hlasitost"
                min="0"
                max="100"
                step="1"
                value={muted ? 0 : Math.round(volume * 100)}
                onChange={(e) => level(+e.target.value / 100)}
                style={
                  {
                    "--played": (muted ? 0 : volume * 100) + "%",
                  } as React.CSSProperties
                }
              />
              <div className="seek-pair">
                <button
                  disabled={!seekable}
                  aria-label="Zpět 10 sekund"
                  onClick={() => seek.current(time - 10)}
                >
                  <RotateCcw />
                </button>
                <button
                  disabled={!seekable}
                  aria-label="Vpřed 10 sekund"
                  onClick={() => seek.current(time + 10)}
                >
                  <RotateCw />
                </button>
              </div>
              <PlayerOptions
                source={source}
                time={time}
                visible={setMenu}
                tracks={tracks}
                selected={selected}
                selectAudio={(id) => {
                  if (sound.current) sound.current.audioTrack = id;
                }}
                subtitles={subtitles}
                embedded={cues}
                selectSubtitle={(id) => {
                  setCues([]);
                  if (picture.current) picture.current.subtitleTrack = id;
                }}
                speed={speed}
                changeSpeed={(value) => {
                  rate.current = value;
                  audio.current!.playbackRate = video.current!.playbackRate =
                    value;
                  setSpeed(value);
                }}
                fit={fit}
                changeFit={() => setFit(!fit)}
                convert={canConvert ? () => retry(true) : undefined}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
