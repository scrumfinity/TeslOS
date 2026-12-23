"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig, unstable_serialize } from "swr";
import Image from "next/image";
import {
  Bookmark,
  ChevronRight,
  FileVideo,
  LogIn,
  LogOut,
  PanelLeft,
  Puzzle,
  Search,
  UserRound,
  X,
  MonitorPlay,
  Link2,
  Check,
} from "lucide-react";
import {
  continueWatching,
  historyFor,
  readHistory,
  remember,
} from "@/lib/watch-progress";
import { authClient } from "@/lib/client";
import {
  addonSchema,
  youtubeLink,
  type Addon,
  type Source,
  type PublicMedia,
  type CanvasSource,
  type Movie,
  type WatchItem,
} from "@/lib/media";
import { Addons, OwnVideo } from "./sources";
import { StremioLink } from "./stremio-link";
import {
  stremioSession,
  type StremioAccount,
  type StremioTask,
} from "@/lib/stremio-account";
import { Login } from "./login";
import { Board, Detail } from "./stremio";
import { Fullscreen, Player } from "./player";

import { releaseFor } from "@/lib/open-movies";
import { resolveYoutube } from "@/lib/yt-source";
import { YouTube, MediaCatalog } from "./youtube";
function StremioLogo() {
  return <Image src="/stremio.png" alt="" width={24} height={24} unoptimized />;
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
type Panel = "stremio" | "login" | "account" | "addons" | "file";
export function Dashboard({
  media,
  google,
  failed,
}: {
  media: PublicMedia;
  google: boolean;
  failed: boolean;
}) {
  const {
    data: session,
    isPending,
    error: authError,
  } = authClient.useSession();
  const user = session?.user;
  const [panel, setPanel] = useState<Panel>();
  const owner = user?.id ?? null;
  const { cache } = useSWRConfig();
  const accountKey = ["stremio", owner];
  const {
    data: account,
    mutate: mutateAccount,
    isLoading: restoring,
    error: syncError,
  } = useSWR<StremioAccount | null>(
    isPending || authError ? null : accountKey,
    async (): Promise<StremioAccount | null> =>
      stremioSession(
        owner,
        "sync",
        cache.get(unstable_serialize(accountKey))?.data,
      ),
    {
      refreshInterval: (data) => (data?.missing.length ? 30000 : 120000),
      errorRetryInterval: 30000,
    },
  );
  useEffect(() => {
    if (isPending || authError || typeof BroadcastChannel === "undefined")
      return;
    const channel = new BroadcastChannel("teslos-stremio");
    channel.onmessage = () => {
      void mutateAccount();
    };
    return () => channel.close();
  }, [mutateAccount, isPending, authError, owner]);
  const updateAccount = useCallback(
    async (task: StremioTask, key?: string) => {
      await mutateAccount(
        (previous) => stremioSession(owner, task, previous, key),
        { revalidate: false },
      );
      if (task !== "sync" && typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("teslos-stremio");
        channel.postMessage("changed");
        channel.close();
      }
      if (task === "connect" || task === "disconnect") setPanel(undefined);
    },
    [mutateAccount, owner],
  );
  const [screen, setScreen] = useState<Screen>("Stremio");
  const [collapsed, collapse] = useState(false);
  const [selected, select] = useState<Movie>();
  const [resume, setResume] = useState<WatchItem>();
  const [player, setPlayer] = useState<CanvasSource>();
  const [requestedTitle, setRequestedTitle] = useState("");
  const [ytResolving, setYtResolving] = useState("");
  const [ytError, setYtError] = useState("");
  const ytResolve = useRef<AbortController | null>(null);
  function chooseSource(title: string) {
    setRequestedTitle(title);
    setPanel("file");
  }
  function playCanvas(source: CanvasSource) {
    setPanel(undefined);
    setPlayer(source);
  }
  function movieProgress(movie: Movie, videoId: string) {
    return (position: number, duration: number, ended: boolean) => {
      try {
        remember(historyKey, movie, videoId, position, duration, ended);
        void refreshHistory();
      } catch {
        setWarning("Pozici přehrávání se nepodařilo uložit do zařízení.");
      }
    };
  }
  function youtubeProgress(yt: string, title: string, thumbnail?: string) {
    return movieProgress(
      {
        id: "yt:" + yt,
        type: "movie",
        name: title || "YouTube",
        poster: thumbnail || undefined,
        videos: [],
        trailers: [],
        trailerStreams: [],
      },
      yt,
    );
  }
  async function playYouTubeSource(
    source: Source,
    theme: "youtube" | "stremio",
    context?: { movie: Movie; videoId: string },
  ) {
    if (!source.yt) return;
    const id = releaseFor(source.yt)?.yt ?? source.yt;
    const copy = media[id];
    setYtError("");
    const progress = context
      ? movieProgress(context.movie, context.videoId)
      : youtubeProgress(source.yt, source.title, source.thumbnail);
    const title = context
      ? context.movie.name +
        (source.title && source.title !== context.movie.name
          ? " · " + source.title
          : "")
      : source.title || "YouTube";
    const logo = context
      ? context.movie.logo ||
        "https://images.metahub.space/logo/medium/" + context.movie.id + "/img"
      : null;
    const artwork =
      source.thumbnail ||
      (context ? context.movie.background || context.movie.poster : null) ||
      null;
    const resumeAt = context
      ? watching.find((item) => item.videoId === context.videoId)?.position
      : undefined;
    if (copy) {
      playCanvas({
        ...source,
        ...copy,
        title,
        theme,
        logo,
        artwork,
        resumeAt,
        onProgress: progress,
      });
      return;
    }
    ytResolve.current?.abort();
    const controller = new AbortController();
    ytResolve.current = controller;
    setYtResolving(title);
    try {
      const raster = await resolveYoutube(source.yt, controller.signal);
      if (controller.signal.aborted) return;
      setYtResolving("");
      playCanvas({
        title,
        yt: source.yt,
        video: raster.video.url,
        raster,
        theme,
        logo,
        artwork,
        resumeAt,
        onProgress: progress,
      });
    } catch {
      if (controller.signal.aborted) return;
      setYtResolving("");
      setYtError("YouTube video se nepodařilo připravit. Zkuste to znovu.");
    }
  }
  function playYouTube(source: Source) {
    void playYouTubeSource(source, "youtube");
  }
  useEffect(
    () => () => {
      ytResolve.current?.abort();
    },
    [],
  );
  const [view, setView] = useState(0);
  const [query, search] = useState(""),
    [input, setInput] = useState("");
  const [warning, setWarning] = useState(
    failed ? "Google přihlášení se nezdařilo. Zkuste to znovu." : "",
  );
  const { data: deviceAddons = [] } = useSWR(
    user ? "device-addons" : null,
    () => addonSchema.array().safeParse(local("addons", [])).data ?? [],
  );
  const {
    data: addons = [],
    mutate: refresh,
    error: addonError,
    isLoading: loadingAddons,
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
  const imported = account?.addons ?? [];
  const sources = [
    ...addons,
    ...imported.filter(
      (a) => a.kind === "Streamy" && !addons.some((b) => b.base === a.base),
    ),
  ];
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
      if (!response.ok || !(await response.json()).ok) throw Error();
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
    ytResolve.current?.abort();
    setYtResolving("");
    setYtError("");
    setScreen(page);
    setView((v) => v + 1);
    select(undefined);
    search("");
    setInput("");
    window.scrollTo(0, 0);
  }
  const historyKey = historyFor(owner, account?.id);
  const { data: localHistory = [], mutate: refreshHistory } = useSWR(
    isPending || restoring ? null : historyKey,
    readHistory,
  );
  const watching = continueWatching(localHistory, account?.watching);
  const actions = {
    saved,
    watching,
    playTitle: (source: CanvasSource, movie: Movie, videoId: string) => {
      const resumeAt = watching.find(
        (item) => item.videoId === videoId,
      )?.position;
      playCanvas({
        ...source,
        stremio: true,
        resumeAt,
        logo:
          movie.logo ||
          "https://images.metahub.space/logo/medium/" + movie.id + "/img",
        artwork: movie.background || movie.poster,
        captionLookup: {
          addons: imported.filter((a) => a.kind === "Titulky"),
          type: movie.type,
          videoId,
        },
        onProgress(position, duration, ended) {
          try {
            remember(historyKey, movie, videoId, position, duration, ended);
            void refreshHistory();
          } catch {
            setWarning("Pozici přehrávání se nepodařilo uložit do zařízení.");
          }
        },
      });
    },
    select: (m: Movie, item?: WatchItem) => {
      setResume(item);
      select(m);
      window.scrollTo(0, 0);
    },
    play: (source: CanvasSource) =>
      playCanvas({ ...source, stremio: true }),
    playYoutube: (source: Source, movie: Movie, videoId: string) => {
      void playYouTubeSource(source, "stremio", { movie, videoId });
    },
    chooseSource,
    media,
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
      if (e.key === "Escape" && !panel) {
        if (player) closePlayer();
        else select(undefined);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [player, panel, closePlayer]);
  const yt = screen === "YouTube";
  return (
    <div className={"shell" + (collapsed ? " slim" : "")} data-service={screen}>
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
              ["Stremio", StremioLogo],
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
            onClick={() => chooseSource("")}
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
            {screen === "Stremio" && <StremioLogo />}
            {screen}
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              const value = input.trim();
              const id = yt && youtubeLink(value);
              if (id) {
                playYouTube({ yt: id, title: "YouTube" });
                setInput("");
                return;
              }
              select(undefined);
              search(value);
              setView((v) => v + 1);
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
              className="soft connect account-link"
              disabled={isPending || restoring || !!authError}
              data-connected={!!account}
              aria-label={
                account || syncError ? "Účet Stremio" : "Připojit Stremio"
              }
              onClick={() => setPanel("stremio")}
            >
              {account ? <Check size={18} /> : <Link2 size={18} />}
              <span>
                {isPending || restoring
                  ? "Obnovuji…"
                  : syncError
                    ? "Obnovit účet"
                    : account
                      ? "Připojeno"
                      : "Připojit Stremio"}
              </span>
            </button>
          )}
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
          <Fullscreen />
        </header>
        {(warning || authError || addonError) && (
          <p role="alert">
            {warning ||
              "Účet nebo doplňky se nepodařilo načíst. Zkontrolujte připojení a obnovte stránku."}
          </p>
        )}
        {ytError && <p role="alert">{ytError}</p>}
        {!yt && (syncError || account?.missing.length) ? (
          <button className="sync-warning" onClick={() => setPanel("stremio")}>
            {syncError
              ? "Stremio se nepodařilo obnovit."
              : "Stremio nenačetlo " + account?.missing.join(" a ") + "."}{" "}
            Zkontrolovat připojení
          </button>
        ) : null}
        {yt ? (
          <MediaCatalog value={media}>
            <YouTube
              key={view}
              query={query}
              play={playYouTube}
              home={() => go("YouTube")}
            />
          </MediaCatalog>
        ) : selected ? (
          <Detail
            key={selected.id}
            movie={selected}
            actions={actions}
            addons={sources}
            restoring={isPending || restoring || loadingAddons}
            resume={resume}
            back={() => select(undefined)}
            connect={() => setPanel("addons")}
          />
        ) : (
          <Board
            query={query}
            actions={actions}
            library={screen === "Knihovna"}
            remote={account?.library}
          />
        )}
      </main>
      {panel && (
        <Modal close={() => setPanel(undefined)}>
          {panel === "stremio" ? (
            <StremioLink
              key={owner}
              account={account}
              signed={!!user}
              failed={!!syncError}
              change={updateAccount}
            />
          ) : panel === "login" ? (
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
            <Addons
              addons={addons}
              deviceAddons={deviceAddons}
              signed={!!user}
              save={change}
              account={account}
              failed={!!syncError}
              loading={restoring || isPending}
              refresh={async () => {
                await Promise.all([updateAccount("sync"), refresh()]);
              }}
            />
          ) : (
            <OwnVideo requestedTitle={requestedTitle} play={playCanvas} />
          )}
        </Modal>
      )}
      {ytResolving && (
        <div
          className="loading-title yt-resolving"
          role="status"
          aria-label="Připravuji video"
        >
          <strong>Připravuji video…</strong>
          <div className="load-track">
            <span style={{ width: "35%" }} />
          </div>
        </div>
      )}
      {player && <Player source={player} close={closePlayer} />}
    </div>
  );
}
