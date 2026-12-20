import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { Torrent } from "@/lib/media";

const defaultService = "http://127.0.0.1:11470";
function serviceUrl(input: string) {
  const url = new URL(input.trim() || defaultService);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error();
  return url.href.replace(/\/+$/, "");
}

function streamUrl(base: string, item: Torrent) {
  // Stremio Core's streaming server format. The service chooses the largest
  // file when an add-on did not supply an index. Index 0 is significant.
  const url = new URL(base + "/" + item.hash + "/" + item.index);
  for (const tracker of item.trackers) url.searchParams.append("tr", tracker);
  for (const pattern of item.include) url.searchParams.append("f", pattern);
  return url.href;
}

export function Torrents({
  items,
  play,
}: {
  items: Torrent[];
  play: (url: string, service: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(12);
  const [address, setAddress] = useState(() => {
    try {
      return localStorage.getItem("teslos.service") || "";
    } catch {
      return "";
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) message.current?.scrollIntoView({ block: "center" });
  }, [error]);
  useEffect(() => () => request.current?.abort(), []);
  async function start(item: Torrent) {
    setError("");
    let base;
    try {
      base = serviceUrl(address);
    } catch {
      setError(
        "Zadejte HTTPS adresu Stremio Service nebo ponechte místní výchozí adresu.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const response = await fetch(base + "/settings", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok || !(await response.json())?.values) throw Error();
      if (controller.signal.aborted) return;
      try {
        localStorage.setItem("teslos.service", base);
      } catch {
        /* Playback still works in private mode. */
      }
      play(streamUrl(base, item), base);
    } catch {
      if (!controller.signal.aborted)
        setError(
          "Stremio Service není dostupná. Spusťte Stremio na tomto zařízení, povolte přístup k místní síti nebo nastavte vlastní server.",
        );
    } finally {
      setBusy(false);
    }
  }
  const matching = items.filter((item) =>
    (item.quality + " " + item.label)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <section className="stack torrents">
      <div className="heading">
        <h2>Torrenty · {items.length}</h2>
      </div>
      <small>
        Výběrem spustíte přenos P2P přes Stremio Service. Ostatní účastníci
        mohou vidět vaši IP adresu. Přehrávejte jen obsah, ke kterému máte
        práva.
      </small>
      <details>
        <summary>Stremio Service</summary>
        <label>
          Adresa serveru na tomto zařízení
          <input
            aria-label="Adresa Stremio Service"
            type="url"
            value={address}
            disabled={busy}
            placeholder={defaultService}
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <small>
          Výchozí adresa je {defaultService}. Na jiném zařízení použijte vlastní
          důvěryhodný HTTPS server s podporou CORS.
        </small>
      </details>
      {items.length > 5 && (
        <input
          placeholder="Filtrovat kvalitu, jazyk, název…"
          aria-label="Filtrovat torrenty"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(12);
          }}
        />
      )}
      {busy && <small role="status">Ověřuji Stremio Service…</small>}
      {error && (
        <p ref={message} role="alert">
          {error}
        </p>
      )}
      {!matching.length && <small>Filtru neodpovídá žádný zdroj.</small>}
      {matching.slice(0, limit).map((item, i) => (
        <button
          className="soft torrent"
          key={item.hash + ":" + item.index + ":" + i}
          disabled={busy}
          onClick={() => void start(item)}
        >
          <Play size={18} />
          <span>
            <strong>{item.quality}</strong>
            <small>{item.label}</small>
          </span>
        </button>
      ))}
      {matching.length > limit && (
        <button className="soft" onClick={() => setLimit(limit + 24)}>
          Další zdroje · {matching.length - limit}
        </button>
      )}
    </section>
  );
}
