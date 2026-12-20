"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import {
  Bookmark,
  ChevronRight,
  Clapperboard,
  FileVideo,
  LogIn,
  LogOut,
  PanelLeft,
  Plus,
  Puzzle,
  Search,
  UserRound,
  X,
  MonitorPlay,
  ExternalLink,
} from "lucide-react";
import { authClient } from "@/lib/client";
import {
  addonSchema,
  youtubeLink,
  type Addon,
  type Source,
  type Movie,
} from "@/lib/media";
import { Addons, OwnVideo } from "./sources";
import { Login } from "./login";
import { Board, Detail } from "./stremio";
import { Fullscreen, Player } from "./player";

import { openMovies, releaseFor } from "@/lib/open-movies";
type VideoResult = { yt: string; title: string; channel: string };
function YouTube({
  query,
  play,
}: {
  query: string;
  play: (s: Source) => void;
}) {
  const { data, error } = useSWR(
    query ? "/api/youtube?q=" + encodeURIComponent(query) : null,
    async (url) => {
      const response = await fetch(url),
        result = await response.json();
      if (!response.ok) throw Error(result.error);
      return result as VideoResult[];
    },
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );
  const list = query ? data : openMovies;
  return (
    <section className="yt">
      <h2>{query ? "Výsledky hledání" : "Krátké filmy"}</h2>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !list ? (
        <p>Vyhledávám…</p>
      ) : !list.length ? (
        <p>Bez výsledků.</p>
      ) : (
        <div className="grid">
          {list.map((v) => (
            <button key={v.yt} className="poster" onClick={() => play(v)}>
              <div
                className="cover"
                style={{
                  backgroundImage:
                    "url(https://i.ytimg.com/vi/" + v.yt + "/hqdefault.jpg)",
                }}
              />
              <strong>{v.title}</strong>
              <small>
                {v.channel} ·{" "}
                {releaseFor(v.yt) ? "Canvas · Wikimedia Commons" : "YouTube ↗"}
              </small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Modal({
  children,
  close,
}: {
  children: React.ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="sheet">
        <button className="dismiss" aria-label="Zavřít" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
function local<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
type Screen = "Stremio" | "YouTube" | "Knihovna";
type Panel = "login" | "account" | "addons" | "file";
export function Dashboard({
  google,
  failed,
}: {
  google: boolean;
  failed: boolean;
}) {
  const {
    data: session,
    isPending,
    error: authError,
  } = authClient.useSession();
  const user = session?.user;
  const [screen, setScreen] = useState<Screen>("Stremio");
  const [panel, setPanel] = useState<Panel>();
  const [collapsed, collapse] = useState(false);
  const [selected, select] = useState<Movie>();
  const [player, setPlayer] = useState<Source & { video: string }>();
  const [external, setExternal] = useState<Source>();
  const [query, search] = useState(""),
    [input, setInput] = useState("");
  const [warning, setWarning] = useState(
    failed ? "Google přihlášení se nezdařilo. Zkuste to znovu." : "",
  );
  const {
    data: addons = [],
    mutate: refresh,
    error: addonError,
  } = useSWR(
    isPending ? null : ["addons", user?.id || "guest"],
    async () => {
      if (!user) return addonSchema.array().parse(local("addons", []));
      const response = await fetch("/api/auth/addons/list");
      if (!response.ok) throw Error();
      return addonSchema.array().parse(await response.json());
    },
    { refreshInterval: user ? 30000 : 0 },
  );
  const libraryKey = "library-" + (user?.id || "guest");
  const { data: saved = [], mutate: update } = useSWR(libraryKey, (key) =>
    local<Movie[]>(key, []),
  );
  async function change(addon: Addon, remove: boolean) {
    if (user) {
      const response = await fetch("/api/auth/addons/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addon, remove }),
      });
      if (!response.ok) throw Error();
    } else
      localStorage.setItem(
        "addons",
        JSON.stringify(
          remove
            ? addons.filter((a) => a.base !== addon.base)
            : [...addons, addon],
        ),
      );
    await refresh();
  }
  function go(page: Screen) {
    setScreen(page);
    select(undefined);
    search("");
    setInput("");
    window.scrollTo(0, 0);
  }
  const actions = {
    saved,
    select: (m: Movie) => {
      select(m);
      window.scrollTo(0, 0);
    },
    play: (s: Source) => {
      setPanel(undefined);
      const release = s.yt && releaseFor(s.yt);
      if (s.video) setPlayer({ ...s, video: s.video });
      else if (release) setPlayer({ ...release, yt: s.yt });
      else if (s.yt) setExternal(s);
    },
    save: (m: Movie) => {
      const list = saved.some((a) => a.id === m.id)
        ? saved.filter((a) => a.id !== m.id)
        : [{ ...m, videos: [] }, ...saved];
      try {
        localStorage.setItem(libraryKey, JSON.stringify(list));
        void update(list, false);
      } catch {
        setWarning("V zařízení není místo pro uložení titulu.");
      }
    },
  };
  const closePlayer = useCallback(() => {
    for (const url of [player?.video, player?.audio])
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    setPlayer(undefined);
  }, [player]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && !panel && !external) {
        if (player) closePlayer();
        else select(undefined);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [player, panel, external, closePlayer]);
  const yt = screen === "YouTube";
  return (
    <div className={"shell" + (collapsed ? " slim" : "")}>
      <aside>
        <div className="brand">
          <svg
            viewBox="0 0 36 32"
            width="33"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M1 3h34l-4 6H5zm7 10h20l-4 6h-3v10h-6V19h-3z" />
          </svg>
          <strong>TeslOS</strong>
        </div>
        <nav>
          {(
            [
              ["Stremio", Clapperboard],
              ["YouTube", MonitorPlay],
              ["Knihovna", Bookmark],
            ] as const
          ).map(([name, Icon]) => (
            <button
              key={name}
              title={name}
              aria-label={name}
              aria-current={screen === name ? "page" : undefined}
              onClick={() => go(name)}
            >
              <Icon />
              <span>{name}</span>
            </button>
          ))}
          <button
            aria-label="Vlastní video"
            title="Vlastní video"
            onClick={() => setPanel("file")}
          >
            <FileVideo />
            <span>Vlastní video</span>
          </button>
        </nav>
        <button
          className="profile"
          aria-label={user ? "Účet" : "Přihlásit se"}
          disabled={isPending}
          onClick={() => setPanel(user ? "account" : "login")}
        >
          {user ? <UserRound /> : <LogIn />}
          <span>{user?.name || "Přihlásit se"}</span>
          <ChevronRight size={16} />
        </button>
      </aside>
      <main className="content">
        <header>
          <button
            className="collapse"
            aria-label="Přepnout menu"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </button>
          <button className="title" onClick={() => go(screen)}>
            {screen}
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              const value = input.trim();
              const id = yt && youtubeLink(value);
              if (id) {
                actions.play({ yt: id, title: "YouTube" });
                setInput("");
                return;
              }
              select(undefined);
              search(value);
              window.scrollTo(0, 0);
            }}
          >
            <button aria-label="Hledat">
              <Search size={19} />
            </button>
            <input
              aria-label="Vyhledávání"
              placeholder={
                yt
                  ? "Hledat nebo vložit odkaz na YouTube"
                  : "Hledat filmy a seriály"
              }
              value={input}
              maxLength={512}
              onChange={(e) => setInput(e.target.value)}
            />
            {input && (
              <button
                type="button"
                aria-label="Vymazat"
                onClick={() => go(screen)}
              >
                <X size={17} />
              </button>
            )}
          </form>
          {!yt && (
            <button
              className="soft connect"
              aria-label="Doplňky"
              onClick={() => setPanel("addons")}
            >
              <Puzzle size={18} />
              <span>Doplňky</span>
            </button>
          )}
          {yt && (
            <button
              className="soft connect"
              aria-label="Vložit odkaz"
              onClick={() =>
                document
                  .querySelector<HTMLInputElement>(".search input")
                  ?.focus()
              }
            >
              <Plus size={18} />
              <span>Odkaz</span>
            </button>
          )}
          <Fullscreen />
        </header>
        {(warning || authError || addonError) && (
          <p role="alert">
            {warning ||
              "Účet nebo doplňky se nepodařilo načíst. Zkontrolujte připojení a obnovte stránku."}
          </p>
        )}
        {yt ? (
          <YouTube query={query} play={actions.play} />
        ) : selected ? (
          <Detail
            key={selected.id}
            movie={selected}
            actions={actions}
            addons={addons}
            back={() => select(undefined)}
            connect={() => setPanel("addons")}
          />
        ) : (
          <Board
            query={query}
            actions={actions}
            library={screen === "Knihovna"}
          />
        )}
      </main>
      {panel && (
        <Modal close={() => setPanel(undefined)}>
          {panel === "login" ? (
            <Login google={google} />
          ) : panel === "account" ? (
            <div className="stack">
              <h2>Účet TeslOS</h2>
              <p>{user?.email}</p>
              <button className="soft" onClick={() => setPanel("addons")}>
                <Puzzle />
                Doplňky Stremio
              </button>
              <button
                className="primary"
                onClick={async () => {
                  const result = await authClient.signOut();
                  if (!result.error) location.replace("/");
                  else setWarning("Nepodařilo se odhlásit.");
                }}
              >
                <LogOut />
                Odhlásit zařízení
              </button>
            </div>
          ) : panel === "addons" ? (
            <Addons addons={addons} signed={!!user} save={change} />
          ) : (
            <OwnVideo play={actions.play} />
          )}
        </Modal>
      )}
      {external && (
        <Modal close={() => setExternal(undefined)}>
          <div className="stack">
            <h2>{external.title}</h2>
            <p>
              Pro tenhle titul nemáme přímý zdroj. YouTube neposkytuje snímky
              pro canvas.
            </p>
            <button
              className="primary"
              onClick={() => {
                setExternal(undefined);
                setPanel("file");
              }}
            >
              <FileVideo />
              Vybrat zdroj pro canvas
            </button>
            <a
              className="soft"
              href={"https://www.youtube.com/watch?v=" + external.yt}
              target="_blank"
              rel="noreferrer"
            >
              Otevřít na YouTube <ExternalLink size={17} />
            </a>
          </div>
        </Modal>
      )}
      {player && <Player source={player} close={closePlayer} />}
    </div>
  );
}
