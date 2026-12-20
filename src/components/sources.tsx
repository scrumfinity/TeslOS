import { useState } from "react";
import { Check, FileVideo, Link2, Play, Plus, Trash2 } from "lucide-react";
import {
  type Addon,
  type CanvasSource,
  directLink,
  loadAddon,
  youtubeLink,
} from "@/lib/media";
export function Addons({
  addons,
  save,
  signed,
}: {
  addons: Addon[];
  save: (addon: Addon, remove: boolean) => Promise<void>;
  signed: boolean;
}) {
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function edit(remove?: Addon) {
    setBusy(true);
    setError("");
    try {
      const addon = remove || (await loadAddon(link));
      if (!remove && addons.some((a) => a.base === addon.base))
        return setError("Doplněk už je připojený.");
      if (!remove && addons.length >= 12)
        return setError("Nejdřív odeberte některý z doplňků.");
      await save(addon, !!remove);
      if (!remove) setLink("");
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
      <button className="primary" disabled={busy || !link.trim()}>
        <Plus />
        Přidat doplněk
      </button>
      {error && <p role="alert">{error}</p>}
      <small>
        {signed
          ? "Doplňky se synchronizují s účtem TeslOS."
          : "Jako host ukládáte doplňky jen v tomto prohlížeči."}
      </small>
      <div className="line">
        <Check />
        Cinemeta <small>Katalog</small>
      </div>
      <div className="line">
        <Check />
        Blender Foundation <small>Volné filmy</small>
      </div>
      {addons.map((a) => (
        <div className="line" key={a.base}>
          {a.name}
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
export function OwnVideo({ play }: { play: (s: CanvasSource) => void }) {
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
          title: file.name || "Vlastní video",
          video: video || URL.createObjectURL(file),
          audio: audioFile.size
            ? URL.createObjectURL(audioFile)
            : directLink(audioURL),
        });
      }}
    >
      <h2>Vlastní video</h2>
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
