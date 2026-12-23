import Image from "next/image";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import useSWR from "swr";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MonitorPlay,
  Play,
} from "lucide-react";
import { openMovies, releaseFor } from "@/lib/open-movies";
import {
  channelInput,
  featured,
  type Channel,
  type Clip,
  type Feed,
} from "@/lib/youtube";
import type { Source, PublicMedia } from "@/lib/media";

export const MediaCatalog = createContext<PublicMedia>({});
type Action = (source: Source) => void;
type Choose = (channel: string) => void;
const opts = {
  shouldRetryOnError: false,
  revalidateOnFocus: false,
  dedupingInterval: 60000,
};
async function load(path: string): Promise<Feed> {
  const res = await fetch(path);
  const body = await res.json();
  if (!res.ok) throw Error(body.error);
  return body;
}
function thumb(url: string) {
  return { backgroundImage: "url(" + JSON.stringify(url) + ")" };
}
function Author({ channel, choose }: { channel: Channel; choose: Choose }) {
  return (
    <button className="author" onClick={() => choose(channel.id)}>
      <span className="avatar" aria-hidden="true">
        {channel.title.slice(0, 1).toUpperCase()}
        {/^https:\/\/yt3\.ggpht\.com\/[\w=-]+$/.test(channel.avatar) && (
          <Image
            src={channel.avatar}
            width={43}
            height={43}
            alt=""
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
      </span>
      <span>
        <strong>{channel.title}</strong>
        {channel.handle && (
          <small>
            {channel.handle}
            {channel.subscribers
              ? " · " +
                Number(channel.subscribers).toLocaleString("cs-CZ") +
                " odběratelů"
              : ""}
          </small>
        )}
      </span>
      <ChevronRight size={18} />
    </button>
  );
}
function Cards({
  clips,
  play,
  choose,
}: {
  clips: Clip[];
  play: Action;
  choose?: Choose;
}) {
  const media = useContext(MediaCatalog);
  return clips.map((v) => {
    const local = releaseFor(v.yt) || media[v.yt];

    const card = (
      <>
        <span className="cover" style={thumb(v.thumbnail)}>
          <span className="tag">
            {!local ? (
              <MonitorPlay size={13} />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
            {local ? "Canvas" : "YouTube"}
          </span>
        </span>
        <strong>{v.title}</strong>
      </>
    );
    return (
      <article className="clip" key={v.yt}>
        <button
          className="poster"
          aria-label={v.title + (local ? " · Canvas" : " · YouTube")}
          onClick={() => play(v)}
        >
          {card}
        </button>
        {choose ? (
          <button className="byline" onClick={() => choose(v.channelId)}>
            {v.channel}
          </button>
        ) : (
          <small>
            {v.published
              ? new Date(v.published).toLocaleDateString("cs-CZ")
              : "Blender Foundation · Blender Video"}
          </small>
        )}
      </article>
    );
  });
}
function Shelf({
  channel,
  play,
  choose,
}: {
  channel?: string;
  play: Action;
  choose: Choose;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const { data, error, mutate } = useSWR(
    channel ? "/api/youtube?channel=" + channel : null,
    load,
    opts,
  );
  const clips = channel
    ? data?.videos
    : openMovies.map((m) => ({
        ...m,
        channelId: "",
        thumbnail: "https://i.ytimg.com/vi/" + m.yt + "/hqdefault.jpg",
        published: "",
      }));
  function scroll(direction: number) {
    rail.current!.scrollBy({
      left: rail.current!.clientWidth * 0.9 * direction,
      behavior: "smooth",
    });
  }
  if (error)
    return (
      <button className="soft" onClick={() => mutate()}>
        Načíst kanál znovu
      </button>
    );
  if (!clips) return <div className="skeleton" />;
  return (
    <section>
      <div className="heading">
        {data?.channels[0] ? (
          <Author channel={data.channels[0]} choose={choose} />
        ) : (
          <h2>Volně k přehrání</h2>
        )}
        <button aria-label="Předchozí videa" onClick={() => scroll(-1)}>
          <ChevronLeft />
        </button>
        <button aria-label="Další videa" onClick={() => scroll(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="rail" ref={rail}>
        <Cards clips={clips} play={play} />
      </div>
    </section>
  );
}
function Listing({
  channel,
  query,
  play,
  choose,
}: {
  channel?: string;
  query: string;
  play: Action;
  choose: Choose;
}) {
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState<string | undefined>();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [videos, setVideos] = useState<Clip[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const processed = useRef("");
  const args = new URLSearchParams(channel ? { channel } : { q: query, kind });
  if (page) args.set("page", page);
  const key = "/api/youtube?" + args;
  const { data, error, mutate, isLoading, isValidating } = useSWR(
    key,
    load,
    opts,
  );
  useEffect(() => {
    if (!data) return;
    const marker = key + "|" + (data.next || "");
    if (processed.current === marker) return;
    processed.current = marker;
    setChannels((old) => {
      const seen = new Set(old.map((c) => c.id));
      return [...old, ...data.channels.filter((c) => !seen.has(c.id))];
    });
    setVideos((old) => {
      const seen = new Set(old.map((v) => v.yt));
      return [...old, ...data.videos.filter((v) => !seen.has(v.yt))];
    });
    setNext(data.next);
    setLoadingMore(false);
  }, [data, key]);
  useEffect(() => {
    const node = sentinel.current;
    if (
      !node ||
      !next ||
      error ||
      loadingMore ||
      isLoading ||
      isValidating
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLoadingMore(true);
          setPage(next);
        }
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [next, error, loadingMore, isLoading, isValidating]);
  function changeKind(value: string) {
    processed.current = "";
    setKind(value);
    setPage(undefined);
    setChannels([]);
    setVideos([]);
    setNext(undefined);
    setLoadingMore(false);
  }
  const empty =
    !channels.length && !videos.length && !data && !error && isLoading;
  return (
    <>
      {!channel && (
        <div className="seasons">
          {[
            ["all", "Vše"],
            ["video", "Videa"],
            ["channel", "Kanály"],
          ].map(([k, label]) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => changeKind(k)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {error && !channels.length && !videos.length ? (
        <div className="stack">
          <p role="alert">{error.message}</p>
          <button className="soft" onClick={() => mutate()}>
            Zkusit znovu
          </button>
        </div>
      ) : empty ? (
        <div className="skeleton" />
      ) : (
        <>
          {channels.length > 0 && (
            <div className="stack">
              {!channel && <h2>Kanály</h2>}
              {channels.map((c) => (
                <Author key={c.id} channel={c} choose={choose} />
              ))}
            </div>
          )}
          {videos.length > 0 && (
            <section>
              <h2>{channel ? "Nejnovější videa" : "Videa"}</h2>
              <div className="grid">
                <Cards
                  clips={videos}
                  play={play}
                  choose={channel ? undefined : choose}
                />
              </div>
            </section>
          )}
          {!channels.length &&
            !videos.length &&
            data &&
            !loadingMore &&
            !next && <p>Žádné výsledky.</p>}
          {error && (channels.length > 0 || videos.length > 0) && (
            <div className="stack">
              <p role="alert">{error.message}</p>
              <button className="soft" onClick={() => mutate()}>
                Zkusit znovu
              </button>
            </div>
          )}
          {next && !error && (
            <div ref={sentinel} className="lazy-sentinel" aria-hidden="true" />
          )}
          {loadingMore && !error && (
            <div className="lazy-status" role="status">
              Načítám další…
            </div>
          )}
        </>
      )}
    </>
  );
}
export function YouTube({
  query,
  play,
  home,
}: {
  query: string;
  play: Action;
  home: () => void;
}) {
  const [chosen, setChosen] = useState<string>();
  const channel = chosen || channelInput(query);
  const { data, error, mutate } = useSWR(
    query || channel ? null : "/api/youtube?channel=" + featured[0],
    load,
    opts,
  );
  function choose(id: string) {
    setChosen(id);
    window.scrollTo(0, 0);
  }
  return (
    <section className="yt stack">
      {channel && (
        <button
          className="soft back-channel"
          onClick={() => {
            if (chosen) setChosen(undefined);
            else home();
          }}
        >
          <ArrowLeft />
          {chosen && query ? "Zpět na výsledky" : "Zpět na YouTube"}
        </button>
      )}
      {query || channel ? (
        <Listing
          key={channel || query}
          channel={channel}
          query={query}
          play={play}
          choose={choose}
        />
      ) : (
        <>
          <div className="heading">
            <h2>Kanály</h2>
            <MonitorPlay />
          </div>
          {error ? (
            <button className="soft" onClick={() => mutate()}>
              {error.message} · Zkusit znovu
            </button>
          ) : data ? (
            <Shelf channel={featured[0]} play={play} choose={choose} />
          ) : (
            <div className="skeleton" />
          )}
          <Shelf play={play} choose={choose} />
          {data &&
            featured
              .slice(1)
              .map((id) => (
                <Shelf key={id} channel={id} play={play} choose={choose} />
              ))}
        </>
      )}
    </section>
  );
}
