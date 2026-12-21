import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Captions,
  Check,
  Ellipsis,
  Gauge,
  Scan,
  Upload,
} from "lucide-react";
import { parseCaptions, type Caption } from "@/lib/playback";
import { subtitleList, type CanvasSource } from "@/lib/media";

type Menu = "audio" | "subtitles" | "speed" | "more";
export function PlayerOptions({
  source,
  stats,
  tracks,
  selected,
  selectAudio,
  subtitles,
  selectSubtitle,
  embedded,
  time,
  speed,
  changeSpeed,
  fit,
  changeFit,
  convert,
  visible,
}: {
  source: CanvasSource;
  stats: string;
  tracks: string[];
  selected: number;
  selectAudio: (index: number) => void;
  subtitles: string[];
  selectSubtitle: (index: number) => void;
  embedded: Caption[];
  time: number;
  speed: number;
  changeSpeed: (value: number) => void;
  fit: boolean;
  changeFit: () => void;
  convert?: () => void;
  visible: (open: boolean) => void;
}) {
  const [menu, setMenu] = useState<Menu>();
  const [size, setSize] = useState(100);
  const [delay, setDelay] = useState(0);
  const [choice, setChoice] = useState("off");
  const [custom, setCustom] = useState<Caption[]>([]);
  const [error, setError] = useState("");
  const [available, setAvailable] = useState(source.subtitles || []);
  const [searching, setSearching] = useState(false);
  const [file, setFile] = useState("");
  const popup = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  function open(value?: Menu) {
    setMenu(value);
    visible(!!value);
  }
  const search = useRef<AbortController | null>(null);
  async function findSubtitles() {
    if (!source.captionLookup) return;
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    setError("");
    try {
      const result = await subtitleList(
        source.captionLookup,
        controller.signal,
      );
      if (!result.length) setError("Doplňky nevrátily žádné dostupné titulky.");
      setAvailable((previous) => [
        ...new Map([...previous, ...result].map((s) => [s.url, s])).values(),
      ]);
    } finally {
      setSearching(false);
    }
  }
  useEffect(
    () => () => {
      pending.current?.abort();
      search.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!menu) return;
    function dismiss(e: PointerEvent) {
      if (!popup.current?.contains(e.target as Node)) {
        setMenu(undefined);
        visible(false);
      }
    }
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenu(undefined);
        visible(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", keys, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", keys, true);
    };
  }, [menu, visible]);
  async function choose(id: string, upload?: File) {
    pending.current?.abort();
    setChoice(id);
    setCustom([]);
    setError("");
    selectSubtitle(id.startsWith("embedded-") ? Number(id.slice(9)) : -1);
    if (id === "off" || id.startsWith("embedded-")) return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      let content: string;
      if (upload) {
        if (upload.size > 5000000) throw Error();
        content = await upload.text();
      } else {
        const url = available[Number(id)];
        if (!url) throw Error();
        const res = await fetch(url.url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(14000),
          ]),
        });
        if (!res.ok) throw Error();
        content = await res.text();
      }
      if (controller.signal.aborted) return;
      const cues = parseCaptions(content);
      if (!cues.length) throw Error();
      setCustom(cues);
      setFile(upload?.name || "");
    } catch {
      if (!controller.signal.aborted) {
        setError(
          "Titulky nelze načíst. Použijte soubor SRT nebo WebVTT v UTF-8.",
        );
        setChoice("off");
      }
    }
  }
  const cueTime = time - delay;
  const captions =
    choice === "off" ? [] : choice.startsWith("embedded-") ? embedded : custom;
  const line = Array.from(
    new Set(
      captions
        .filter((c) => c.start <= cueTime && cueTime < c.end)
        .map((c) => c.text),
    ),
  ).join("\n");
  function trigger(id: Menu, label: string, icon: React.ReactNode) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={menu === id}
        onClick={() => open(menu === id ? undefined : id)}
      >
        {icon}
      </button>
    );
  }
  return (
    <>
      {line && (
        <div className="sub-line">
          <span style={{ fontSize: size + "%" }}>{line}</span>
        </div>
      )}
      <div ref={popup} className="play-options">
        {trigger(
          "speed",
          "Rychlost přehrávání",
          speed === 1 ? <Gauge /> : <span>{speed}×</span>,
        )}
        {trigger("subtitles", "Titulky", <Captions />)}
        {trigger("audio", "Zvuková stopa", <AudioLines />)}
        {trigger("more", "Další možnosti", <Ellipsis />)}
        {menu && (
          <div className="play-menu">
            {menu === "speed" && (
              <>
                <strong>Rychlost přehrávání</strong>
                {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      changeSpeed(v);
                      open();
                    }}
                  >
                    {v}× {v === speed && <Check />}
                  </button>
                ))}
              </>
            )}
            {menu === "audio" && (
              <>
                <strong>Zvuková stopa</strong>
                {tracks.length === 0 ? (
                  <small>
                    {source.audio
                      ? "Samostatná zvuková stopa"
                      : "Výchozí stopa"}
                  </small>
                ) : (
                  tracks.map((t, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        selectAudio(i);
                        open();
                      }}
                    >
                      {t}
                      {i === selected && <Check />}
                    </button>
                  ))
                )}
                {convert && (
                  <button onClick={convert}>
                    Převést zvuk přes Stremio Service
                  </button>
                )}
              </>
            )}
            {menu === "subtitles" && (
              <>
                <strong>Titulky</strong>
                <select
                  aria-label="Jazyk titulků"
                  value={choice}
                  onChange={(e) => void choose(e.target.value)}
                >
                  <option value="off">Vypnuto</option>
                  {subtitles.map((lang, i) => (
                    <option key={i} value={"embedded-" + i}>
                      {lang}
                    </option>
                  ))}
                  {available.map((s, i) => (
                    <option key={s.url} value={String(i)}>
                      {s.lang}
                    </option>
                  ))}
                  {choice === "file" && <option value="file">{file}</option>}
                </select>
                {!!source.captionLookup?.addons.length && (
                  <button onClick={findSubtitles} disabled={searching}>
                    {searching ? "Hledám…" : "Najít titulky v doplňcích"}
                  </button>
                )}
                <label className="upload">
                  <Upload size={18} />
                  Načíst SRT nebo VTT
                  <input
                    aria-label="Soubor titulků"
                    type="file"
                    accept=".vtt,.srt"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void choose("file", f);
                      e.target.value = "";
                    }}
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <label>
                  Velikost · {size} %
                  <input
                    aria-label="Velikost titulků"
                    type="range"
                    min="60"
                    max="180"
                    step="10"
                    value={size}
                    onChange={(e) => setSize(+e.target.value)}
                  />
                </label>
                <label>
                  Posun · {delay.toFixed(1)} s
                  <input
                    aria-label="Posun titulků"
                    type="range"
                    min="-10"
                    max="10"
                    step=".1"
                    value={delay}
                    onChange={(e) => setDelay(+e.target.value)}
                  />
                </label>
              </>
            )}
            {menu === "more" && (
              <>
                <strong>Možnosti přehrávání</strong>
                {stats && <small>{stats}</small>}
                <button
                  onClick={() => {
                    changeFit();
                    open();
                  }}
                >
                  <Scan /> {fit ? "Zobrazit celý obraz" : "Vyplnit obrazovku"}
                </button>
                <button onClick={() => open("speed")}>
                  <Gauge />
                  Rychlost · {speed}×
                </button>
                <button onClick={() => open("audio")}>
                  <AudioLines />
                  Zvuková stopa
                </button>
                <button onClick={() => open("subtitles")}>
                  <Captions />
                  Titulky
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
