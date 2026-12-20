import Image from "next/image";
import { createContext, useContext, useRef, useState } from "react";
import useSWR from "swr";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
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
    const outside = !local && v.externalOnly;
    const card = (
      <>
        <span className="cover" style={thumb(v.thumbnail)}>
          <span className="tag">
            {outside ? (
              <ExternalLink size={13} />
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
        {outside ? (
          <a
            className="poster"
            aria-label={v.title + " · Otevřít na YouTube"}
            target="_blank"
            rel="noreferrer"
            href={"https://www.youtube.com/watch?v=" + v.yt}
          >
            {card}
          </a>
        ) : (
          <button
            className="poster"
            aria-label={v.title + (local ? " · Canvas" : " · YouTube")}
            onClick={() => play(v)}
          >
            {card}
          </button>
        )}
        {choose ? (
          <button className="byline" onClick={() => choose(v.channelId)}>
            {v.channel}
          </button>
        ) : (
          <small>
            {v.published
              ? new Date(v.published).toLocaleDateString("cs-CZ")
              : "Blender Foundation · Wikimedia Commons"}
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
  const [pages, setPages] = useState<string[]>([]);
  const args = new URLSearchParams(channel ? { channel } : { q: query, kind });
  if (pages.length) args.set("page", pages.at(-1)!);
  const { data, error, mutate } = useSWR("/api/youtube?" + args, load, opts);
  const next = data?.next;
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
              onClick={() => {
                setKind(k);
                setPages([]);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {error ? (
        <div className="stack">
          <p role="alert">{error.message}</p>
          <button className="soft" onClick={() => mutate()}>
            Zkusit znovu
          </button>
        </div>
      ) : !data ? (
        <div className="skeleton" />
      ) : (
        <>
          {data.channels.length > 0 && (
            <div className="stack">
              {!channel && <h2>Kanály</h2>}
              {data.channels.map((c) => (
                <Author key={c.id} channel={c} choose={choose} />
              ))}
            </div>
          )}
          {data.videos.length > 0 && (
            <section>
              <h2>{channel ? "Nejnovější videa" : "Videa"}</h2>
              <div className="grid">
                <Cards
                  clips={data.videos}
                  play={play}
                  choose={channel ? undefined : choose}
                />
              </div>
            </section>
          )}
          {!data.channels.length && !data.videos.length && (
            <p>Žádné výsledky.</p>
          )}
        </>
      )}
      <div className="actions">
        {pages.length > 0 && (
          <button
            className="soft"
            onClick={() => {
              setPages((p) => p.slice(0, -1));
              window.scrollTo(0, 0);
            }}
          >
            <ChevronLeft />
            Předchozí
          </button>
        )}
        {next && (
          <button
            className="soft"
            onClick={() => {
              setPages((p) => [...p, next]);
              window.scrollTo(0, 0);
            }}
          >
            Další výsledky
            <ChevronRight />
          </button>
        )}
      </div>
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
