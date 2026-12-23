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
} from "lucide-react";
import { PlayerOptions } from "./player-options";
import { createPlayer } from "@/lib/canvas-player";
import type { Caption } from "@/lib/playback";
import type { CanvasSource } from "@/lib/media";
import { releaseFor } from "@/lib/open-movies";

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
        "player cinema" +
        (source.theme === "youtube" ? " yt-theme" : "") +
        (idle && !pinned ? " idle" : "")
      }
      onPointerMove={wake}
      onPointerDown={wake}
      onWheel={wake}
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
              "https://creativecommons.org/licenses/" + release.license + "/"
            }
            target="_blank"
            rel="noreferrer"
            title="Blender Foundation"
          >
            CC {release.license.replace("/", " ").toUpperCase()}
          </a>
        )}
        <Fullscreen />
      </div>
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
  const engine = useRef<ReturnType<typeof createPlayer> | null>(null);
  const [stats, setStats] = useState("");
  const canConvert =
    !force &&
    !source.raster &&
    !source.audio &&
    !!(source.service || source.video.startsWith("https://"));

  const canvas = useRef<HTMLCanvasElement>(null);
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
  useEffect(() => {
    const player = createPlayer(canvas.current!, source, position, force, {
      audioTracks: setTracks,
      selected: setSelected,
      subtitles: setSubtitles,
      cues: (incoming) => setCues((old) => [...old, ...incoming].slice(-3000)),
      playing: setPlaying,
      waiting: setWaiting,
      blocked: setBlocked,
      error: setError,
      progress: setProgress,
      duration: setDuration,
      seekable: setSeekable,
      time: setTime,
      stats: setStats,
    });
    engine.current = player;
    return () => {
      engine.current = null;
      player.dispose();
    };
  }, [source, force, position]);
  function level(value: number) {
    engine.current?.volume(value);
    setVolume(value);
    setMuted(value === 0);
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
      <div className="screen">
        <canvas
          ref={canvas}
          style={{ objectFit: fit ? "cover" : "contain" }}
          onClick={() => engine.current?.toggle()}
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
              onClick={() => engine.current?.toggle()}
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
                onChange={(e) => engine.current?.seek(+e.target.value)}
              />
              <span>{duration ? clock(duration) : "--:--"}</span>
            </div>
            <div className="controls">
              <button
                aria-label={playing ? "Pauza" : "Přehrát"}
                onClick={() => engine.current?.toggle()}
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
                    engine.current?.mute(!muted);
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
                  onClick={() => engine.current?.seek(time - 10)}
                >
                  <RotateCcw />
                </button>
                <button
                  disabled={!seekable}
                  aria-label="Vpřed 10 sekund"
                  onClick={() => engine.current?.seek(time + 10)}
                >
                  <RotateCw />
                </button>
              </div>
              <PlayerOptions
                stats={stats}
                source={source}
                time={time}
                visible={setMenu}
                tracks={tracks}
                selected={selected}
                selectAudio={(id) => {
                  engine.current?.audio(id);
                }}
                subtitles={subtitles}
                embedded={cues}
                selectSubtitle={(id) => {
                  setCues([]);
                  engine.current?.subtitle(id);
                }}
                speed={speed}
                changeSpeed={(value) => {
                  engine.current?.speed(value);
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
