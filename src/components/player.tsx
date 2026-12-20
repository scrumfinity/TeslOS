import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
  ExternalLink,
} from "lucide-react";
import type { Source } from "@/lib/media";
import { releaseFor } from "@/lib/open-movies";
type CanvasSource = Source & { video: string };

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
}: {
  source: CanvasSource;
  close: () => void;
}) {
  const release = source.yt && releaseFor(source.yt);
  return (
    <section className="player">
      <div className="bar">
        <button aria-label="Zavřít video" onClick={close}>
          <X />
        </button>
        <strong>{source.title}</strong>
        {release && (
          <a
            className="credit"
            href={release.credit}
            target="_blank"
            rel="noreferrer"
            title="Blender Foundation · Wikimedia Commons"
          >
            CC {release.license.replace("/", " ").toUpperCase()}
          </a>
        )}
        {source.yt && (
          <a
            href={"https://www.youtube.com/watch?v=" + source.yt}
            target="_blank"
            rel="noreferrer"
          >
            YouTube <ExternalLink size={17} />
          </a>
        )}
        <Fullscreen />
      </div>
      <CanvasPlayer source={source} />
    </section>
  );
}
function CanvasPlayer({ source }: { source: CanvasSource }) {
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
  const toggle = useRef(() => {}),
    seek = useRef<(value: number) => void>(() => {});
  useEffect(() => {
    const v = video.current!,
      a = audio.current!,
      c = canvas.current!,
      ctx = c.getContext("2d", { alpha: false })!;
    let active = true,
      wanted = false,
      frame = 0,
      attempt = 0;
    const hasCallback = typeof v.requestVideoFrameCallback === "function";
    let lastProgress = Date.now(),
      lastTime = 0;
    function pause() {
      wanted = false;
      attempt++;
      a.pause();
      v.pause();
      setPlaying(false);
      setWaiting(false);
    }
    function fail() {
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
      const canSeek = [v, a].every(
        (m) => m.seekable.length && m.seekable.end(m.seekable.length - 1) > 0,
      );
      setSeekable(canSeek);
      if (!wanted || v.seeking || a.seeking) return;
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
      if (v.paused || a.paused) {
        play();
        return;
      }
      const drift = a.currentTime - v.currentTime;
      if (canSeek && Math.abs(drift) > 0.28) v.currentTime = a.currentTime;
      else
        v.playbackRate = Math.abs(drift) < 0.035 ? 1 : drift > 0 ? 1.05 : 0.95;
    }
    function play() {
      if (!wanted) lastProgress = Date.now();
      const id = ++attempt;
      if (v.ended || a.ended) v.currentTime = a.currentTime = 0;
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
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) setDuration(v.duration);
    };
    v.onseeked = draw;
    v.onloadeddata = draw;
    v.onerror = a.onerror = fail;
    v.onended = a.onended = pause;
    v.onwaiting = a.onwaiting = () => setWaiting(true);
    a.ontimeupdate = () => setTime(a.currentTime);
    v.src = source.video;
    a.src = source.audio || source.video;
    tick();
    play();
    const timer = setInterval(sync, 160);
    function keys(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        toggle.current();
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        seek.current(a.currentTime + (e.key === "ArrowLeft" ? -10 : 10));
    }
    window.addEventListener("keydown", keys);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("keydown", keys);
      if (hasCallback) v.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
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
  }, [source]);
  return (
    <>
      <video hidden muted playsInline ref={video} crossOrigin="anonymous" />
      <audio hidden ref={audio} crossOrigin="anonymous" />
      <div className="screen">
        <canvas ref={canvas} onClick={() => toggle.current()} />
        {error ? (
          <p role="alert">{error}</p>
        ) : waiting ? (
          <span className="spinner" />
        ) : (
          !playing && (
            <button
              className="primary"
              aria-label="Spustit"
              onClick={() => toggle.current()}
            >
              <Play fill="currentColor" />
              {blocked && "Přehrát"}
            </button>
          )
        )}
      </div>
      {!error && (
        <div className="controls">
          <button
            disabled={!seekable}
            aria-label="Zpět 10 sekund"
            onClick={() => seek.current(time - 10)}
          >
            <RotateCcw />
          </button>
          <button
            aria-label={playing ? "Pauza" : "Přehrát"}
            onClick={() => toggle.current()}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button
            disabled={!seekable}
            aria-label="Vpřed 10 sekund"
            onClick={() => seek.current(time + 10)}
          >
            <RotateCw />
          </button>
          <small>{clock(time)}</small>
          <input
            aria-label="Pozice"
            type="range"
            min="0"
            max={duration}
            disabled={!duration || !seekable}
            step=".1"
            value={time}
            onChange={(e) => seek.current(Number(e.target.value))}
          />
          <small>{clock(duration)}</small>
          <button
            aria-label={muted ? "Zapnout zvuk" : "Ztlumit"}
            onClick={() => {
              audio.current!.muted = !muted;
              setMuted(!muted);
            }}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
        </div>
      )}
    </>
  );
}
