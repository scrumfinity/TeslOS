import { useState } from "react";
import type { StremioAccount } from "@/lib/stremio-account";
import {
  RefreshCw,
  Check,
  FileVideo,
  Link2,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import {
  type Addon,
  type CanvasSource,
  directLink,
  loadAddon,
  youtubeLink,
} from "@/lib/media";
export function Addons({
  addons,
  deviceAddons,
  save,
  signed,
  account,
  failed,
  loading,
  refresh,
}: {
  account?: StremioAccount | null;
  failed: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  addons: Addon[];
  deviceAddons: Addon[];
  save: (addon: Addon, remove: boolean) => Promise<void>;
  signed: boolean;
}) {
  const imported = account?.addons ?? [];
  const available = deviceAddons.filter(
    (a) => ![...imported, ...addons].some((b) => a.base === b.base),
  );
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function edit(remove?: Addon, fromDevice?: Addon) {
    setBusy(true);
    setError("");
    try {
      const addon = remove || fromDevice || (await loadAddon(link));
      if (
        !remove &&
        [...addons, ...imported].some((a) => a.base === addon.base)
      )
        return setError("Doplněk už je připojený.");
      if (!remove && addons.length >= 12)
        return setError("Nejdřív odeberte některý z doplňků.");
      await save(addon, !!remove);
      if (!remove && !fromDevice) setLink("");
    } catch {
      setError(
        remove
          ? "Odebrání se nezdařilo."
          : "Doplněk nelze přidat. Zkontrolujte odkaz, podporu streamů, CORS a přihlášení.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void edit();
      }}
    >
      <h2>Doplňky Stremio</h2>
      {loading && <small>Načítám doplňky…</small>}
      {(account || failed) && (
        <>
          <button
            type="button"
            className="soft"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await refresh();
              } catch {
                setError("Doplňky se nepodařilo obnovit.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={18} /> Obnovit ze Stremia
          </button>
          {(failed || account?.missing.includes("doplňky")) && (
            <p role="alert">Seznam ze Stremia se nepodařilo načíst.</p>
          )}
          <small>
            Doplňky z účtu spravujete přímo ve Stremiu. Zdroje videí načítáme
            jen z doplňků se streamy.
          </small>
          {imported
            .filter((a) => !addons.some((b) => a.base === b.base))
            .map((a) => (
              <div className="line" key={a.base}>
                <Check />
                <span>{a.name}</span>
                <small>Stremio · {a.kind}</small>
              </div>
            ))}
        </>
      )}
      <p>
        Vložte odkaz HTTPS nebo stremio:// na důvěryhodný doplněk s přímými
        streamy.
      </p>
      <input
        aria-label="Odkaz na doplněk"
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="https://…/manifest.json"
        required
      />
      <button className="primary" disabled={busy || loading || !link.trim()}>
        <Plus />
        Přidat doplněk
      </button>
      {error && <p role="alert">{error}</p>}
      <small>
        {signed
          ? "Doplňky se synchronizují s účtem TeslOS."
          : "Jako host ukládáte doplňky jen v tomto prohlížeči."}
      </small>
      {!imported.some((a) => a.base === "https://v3-cinemeta.strem.io") && (
        <div className="line">
          <Check />
          Cinemeta <small>Katalog</small>
        </div>
      )}
      <div className="line">
        <Check />
        Blender Foundation <small>Volné filmy</small>
      </div>
      {available.length > 0 && (
        <small>
          Na tomto zařízení jsou i doplňky hosta. K účtu TeslOS přidejte jen ty,
          kterým důvěřujete.
        </small>
      )}
      {available.map((a) => (
        <div key={a.base} className="line">
          <span>{a.name}</span>
          <button
            type="button"
            className="soft"
            disabled={busy || loading}
            aria-label={"Přidat k účtu " + a.name}
            onClick={() => edit(undefined, a)}
          >
            Přidat k účtu
          </button>
        </div>
      ))}
      {addons.map((a) => (
        <div className="line" key={a.base}>
          <span>{a.name}</span>
          <small>
            {imported.some((b) => a.base === b.base) ? "Stremio + " : ""}
            {signed ? "TeslOS" : "Zařízení"}
          </small>
          <button
            type="button"
            aria-label={"Odebrat " + a.name}
            disabled={busy}
            onClick={() => edit(a)}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </form>
  );
}
export function OwnVideo({
  play,
  requestedTitle,
}: {
  requestedTitle: string;
  play: (s: CanvasSource) => void;
}) {
  const [error, setError] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const file = form.get("file") as File,
          audioFile = form.get("audioFile") as File;
        const url = String(form.get("video")),
          audioURL = String(form.get("audio"));
        if (
          (!file.size && youtubeLink(url)) ||
          (!audioFile.size && youtubeLink(audioURL))
        )
          return setError(
            "Vložte přímý odkaz na soubor. Odkaz na YouTube patří do vyhledávání.",
          );
        const video = file.size ? undefined : directLink(url);
        if (
          (!file.size && !video) ||
          (!audioFile.size && audioURL && !directLink(audioURL))
        )
          return setError("Vyberte soubor nebo přímou HTTPS adresu.");
        play({
          title: requestedTitle || file.name || "Vlastní video",
          video: video || URL.createObjectURL(file),
          audio: audioFile.size
            ? URL.createObjectURL(audioFile)
            : directLink(audioURL),
        });
      }}
    >
      <h2>{requestedTitle || "Vlastní video"}</h2>
      {requestedTitle && (
        <p>
          Pro tento titul nemáme přímý zdroj. Vyberte vlastní soubor nebo odkaz
          na video.
        </p>
      )}
      <p>Soubor zůstane v zařízení. Přímý odkaz musí povolit CORS.</p>
      <label>
        <FileVideo />
        Vybrat video
        <input type="file" name="file" accept="video/*" />
      </label>
      <label>
        <Link2 />
        Nebo odkaz
        <input type="url" placeholder="https://…/film.mp4" name="video" />
      </label>
      <details>
        <summary>Samostatná zvuková stopa</summary>
        <input
          aria-label="Zvukový soubor"
          name="audioFile"
          type="file"
          accept="audio/*"
        />
        <input
          aria-label="Odkaz na zvuk"
          type="url"
          name="audio"
          placeholder="https://…/audio.m4a"
        />
      </details>
      {error && <p role="alert">{error}</p>}
      <button className="primary">
        <Play />
        Přehrát
      </button>
    </form>
  );
}
