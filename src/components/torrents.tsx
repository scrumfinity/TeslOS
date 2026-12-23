import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { useLazyLimit } from "@/lib/lazy";
import { defaultStremioService } from "@/lib/playback";
import type { Torrent } from "@/lib/media";

const defaultService = defaultStremioService;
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
  const [last, setLast] = useState<Torrent | null>(null);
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
  const matching = items.filter((item) =>
    (item.quality + " " + item.label)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const { limit, sentinel } = useLazyLimit(matching.length, 12);
  useEffect(() => {
    if (error) message.current?.scrollIntoView({ block: "center" });
  }, [error]);
  useEffect(() => () => request.current?.abort(), []);
  async function start(item: Torrent) {
    setLast(item);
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
      const init: RequestInit & { targetAddressSpace?: "local" | "public" } = {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        cache: "no-store",
      };
      if (base.startsWith("http://")) init.targetAddressSpace = "local";
      const response = await fetch(base + "/settings", init);
      if (!response.ok || !(await response.json())?.values) throw Error();
      if (controller.signal.aborted) return;
      try {
        localStorage.setItem("teslos.service", base);
      } catch {
        /* Playback still works in private mode. */
      }
      play(streamUrl(base, item), base);
    } catch {
      if (!controller.signal.aborted) {
        let permission = "";
        try {
          const status = await navigator.permissions.query({
            name: "local-network-access" as PermissionName,
          });
          permission = status.state;
        } catch {}
        const local = base.startsWith("http://");
        setError(
          permission === "denied" && local
            ? "Prohlížeč blokuje TeslOS přístup k místní síti. Povolte přístup k místní síti v nastavení stránky a zkuste to znovu."
            : local
              ? "Stremio Service není dostupná. Spusťte Stremio na tomto zařízení, povolte přístup k místní síti (Local network access) nebo nechte výchozí server."
              : "Stremio Service není dostupná. Zkontrolujte připojení k internetu a zkuste to znovu.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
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
      <details open={!!error}>
        <summary>Stremio Service</summary>
        <label>
          Adresa Stremio Service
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
          Výchozí je sdílená služba na {defaultService}. Můžete zadat i vlastní
          důvěryhodný HTTPS server s podporou CORS.
        </small>
      </details>
      {items.length > 5 && (
        <input
          placeholder="Filtrovat kvalitu, jazyk, název…"
          aria-label="Filtrovat torrenty"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      {busy && <small role="status">Ověřuji Stremio Service…</small>}
      {error && (
        <div className="stack">
          <p ref={message} role="alert">
            {error}
          </p>
          {last && (
            <button
              className="soft"
              disabled={busy}
              onClick={() => void start(last)}
            >
              Zkusit znovu
            </button>
          )}
        </div>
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
      {limit < matching.length && (
        <div ref={sentinel} className="lazy-sentinel" aria-hidden="true" />
      )}
    </section>
  );
}
