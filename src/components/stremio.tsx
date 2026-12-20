import { useRef, useState } from "react";
import { openMovies, releaseFor } from "@/lib/open-movies";
import useSWR from "swr";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Play,
  Plus,
  Check,
  ArrowLeft,
  Clapperboard,
  ExternalLink,
} from "lucide-react";
import {
  catalog,
  detail,
  streams,
  type Movie,
  type Addon,
  type Source,
  type CanvasSource,
  type PublicMedia,
  type Episode,
} from "@/lib/media";

type Actions = {
  select: (movie: Movie) => void;
  save: (movie: Movie) => void;
  saved: Movie[];
  play: (source: CanvasSource) => void;
  media: PublicMedia;
};
const year = (movie: Movie) => movie.releaseInfo || movie.year;
function info(movie: Movie) {
  return [
    year(movie),
    movie.runtime,
    ...(movie.genres || movie.genre || []).slice(0, 2),
  ]
    .filter(Boolean)
    .join("   ·   ");
}
function Save({ movie, actions }: { movie: Movie; actions: Actions }) {
  const saved = actions.saved.some((m) => m.id === movie.id);
  return (
    <button
      className="round"
      aria-label={saved ? "Odebrat z knihovny" : "Uložit do knihovny"}
      onClick={() => actions.save(movie)}
    >
      {saved ? <Check /> : <Plus />}
    </button>
  );
}
function Art({ src }: { src?: string | null }) {
  return (
    <div
      className="art"
      style={src ? { backgroundImage: "url(" + JSON.stringify(src) + ")" } : {}}
    />
  );
}
function Hero({ actions }: { actions: Actions }) {
  const [slide, setSlide] = useState(0);
  const titles = ["tt1254207", "tt1160419", "tt0816692", "tt1856101"];
  const { data } = useSWR(["hero", titles[slide]], ([, id]) =>
    detail("movie", id),
  );
  if (!data) return null;
  const film = openMovies.find((m) => m.imdb === data.id);
  const tracks = film && actions.media[film.yt];
  return (
    <section className="hero">
      <Art src={data.background} />
      <div className="copy">
        <small className="eyebrow">Výběr TeslOS</small>
        <h1>{data.name}</h1>
        <p>{info(data)}</p>
        <div className="actions">
          <button
            className="primary"
            onClick={() =>
              film && tracks
                ? actions.play({ title: data.name, yt: film.yt, ...tracks })
                : actions.select(data)
            }
          >
            <Play size={18} fill="currentColor" />
            {tracks ? "Přehrát film" : "Zobrazit zdroje"}
          </button>
          <Save movie={data} actions={actions} />
        </div>
      </div>
      <div className="dots">
        {titles.map((id, i) => (
          <button
            key={id}
            aria-label={"Tip " + (i + 1)}
            aria-pressed={slide === i}
            onClick={() => setSlide(i)}
          />
        ))}
      </div>
    </section>
  );
}
function Row({
  title,
  items,
  actions,
}: {
  title: string;
  items: Movie[];
  actions: Actions;
}) {
  const rail = useRef<HTMLDivElement>(null);
  function scroll(dir: number) {
    const el = rail.current!;
    el.scrollBy({ left: dir * el.clientWidth * 0.88, behavior: "smooth" });
  }
  return (
    <section className="row">
      <div className="heading">
        <h2>{title}</h2>
        {items.length > 4 && (
          <>
            <button aria-label="Předchozí" onClick={() => scroll(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label="Další" onClick={() => scroll(1)}>
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      <div className="rail" ref={rail}>
        {items.map((m) => (
          <button
            className="poster"
            key={m.id}
            onClick={() => actions.select(m)}
          >
            <div
              className="cover"
              style={
                m.poster
                  ? { backgroundImage: "url(" + JSON.stringify(m.poster) + ")" }
                  : {}
              }
            >
              {!m.poster && <Clapperboard />}
            </div>
            <strong>{m.name}</strong>
            <small>{year(m)}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
function CatalogRow({
  path,
  title,
  actions,
}: {
  path: string;
  title: string;
  actions: Actions;
}) {
  const { data, error, mutate } = useSWR(path, catalog, {
    shouldRetryOnError: false,
  });
  if (error)
    return (
      <button className="soft" onClick={() => mutate()}>
        {title} · Načíst znovu
      </button>
    );
  if (!data)
    return (
      <section className="row">
        <h2>{title}</h2>
        <div className="skeleton" />
      </section>
    );
  if (!data.length) return <p>{title} · Nic jsme nenašli.</p>;
  return <Row title={title} items={data} actions={actions} />;
}
export function Board({
  query,
  actions,
  library,
  remote,
}: {
  query: string;
  actions: Actions;
  library: boolean;
  remote?: Movie[];
}) {
  const { data: open } = useSWR(library ? null : "open", async () => {
    const results = await Promise.allSettled(
      openMovies.map((m) => detail("movie", m.imdb)),
    );
    return results.flatMap((r, i) =>
      r.status === "fulfilled" && r.value.id === openMovies[i].imdb
        ? [r.value]
        : [],
    );
  });
  const playable = open?.filter((m) =>
    m.name.toLowerCase().includes(query.toLowerCase()),
  );
  const matching = (remote ?? []).filter((m) =>
    m.name.toLowerCase().includes(query.toLowerCase()),
  );
  const remoteRow = matching.length ? (
    <Row title="Knihovna Stremio" items={matching} actions={actions} />
  ) : null;
  if (library) {
    const items = actions.saved.filter((x) =>
      x.name.toLowerCase().includes(query.toLowerCase()),
    );
    return items.length || remoteRow ? (
      <>
        {remoteRow}
        {items.length > 0 && (
          <Row title="Moje knihovna" actions={actions} items={items} />
        )}
      </>
    ) : (
      <div className="empty">
        <Bookmark />
        <h2>Žádné uložené tituly</h2>
        <p>V detailu filmu nebo seriálu klepněte na plus.</p>
      </div>
    );
  }
  const extra = query ? "/search=" + encodeURIComponent(query) : "";
  return (
    <>
      {!query && <Hero actions={actions} />}
      {remoteRow}
      {playable && playable.length > 0 && (
        <Row title="Volně k přehrání" items={playable} actions={actions} />
      )}
      <CatalogRow
        path={"movie/top" + extra}
        title={query ? "Filmy" : "Populární filmy"}
        actions={actions}
      />
      <CatalogRow
        path={"series/top" + extra}
        title={query ? "Seriály" : "Populární seriály"}
        actions={actions}
      />
      {!query && (
        <>
          <CatalogRow path="movie/year" title="Nové filmy" actions={actions} />
          <CatalogRow
            path="series/year"
            title="Nové seriály"
            actions={actions}
          />
        </>
      )}
    </>
  );
}
type Details = {
  movie: Movie;
  actions: Actions;
  addons: Addon[];
  connect: () => void;
};
function StreamList({
  movie,
  episode,
  actions,
  addons,
  connect,
}: Details & { episode?: Episode }) {
  const id = episode?.id || movie.id;
  const { data, isLoading } = useSWR(
    addons.length ? ["streams", id, ...addons.map((a) => a.base)] : null,
    () => Promise.allSettled(addons.map((a) => streams(a, movie.type, id))),
  );
  const open = openMovies.find((m) => m.imdb === id);
  const trailer = movie.trailerStreams[0]?.ytId || movie.trailers[0]?.source;
  const streamsFromAddons = (data ?? []).flatMap((r) =>
    r.status === "fulfilled" ? r.value : [],
  );
  const sources: CanvasSource[] = [];
  const external: Source[] = [];
  const resolve = (source: Source) => {
    if (source.video) {
      sources.push({ ...source, video: source.video });
      return;
    }
    if (!source.yt) return;
    const tracks = actions.media[releaseFor(source.yt)?.yt ?? source.yt];
    if (tracks) sources.push({ ...source, ...tracks });
    else external.push(source);
  };
  if (actions.media[id])
    resolve({ title: "Přehrát ze serveru", ...actions.media[id] });
  if (open) {
    resolve({ title: "Přehrát film", yt: open.yt });
    resolve({
      title: "WebM · Wikimedia Commons",
      yt: open.yt,
      video: open.video,
    });
  }
  streamsFromAddons.forEach(resolve);
  const preview = trailer
    ? actions.media[releaseFor(trailer)?.yt ?? trailer]
    : undefined;
  if (trailer && !preview) external.push({ title: "Trailer", yt: trailer });
  return (
    <div className="stack streams">
      <h2>
        {episode
          ? "S" +
            episode.season +
            " E" +
            episode.episode +
            " · " +
            (episode.name || episode.title || "")
          : "Zdroje"}
      </h2>
      {!sources.length && (
        <p>
          {isLoading
            ? "Hledám zdroje…"
            : "Pro tento titul nemáte přímý stream."}
        </p>
      )}
      {data?.some((r) => r.status === "rejected") && (
        <small>Některé doplňky neodpověděly nebo blokují přístup.</small>
      )}
      {sources.map((s, i) => (
        <button
          className="soft"
          key={i}
          onClick={() =>
            actions.play({
              ...s,
              title:
                movie.name +
                (episode
                  ? " · " + (episode.name || episode.title || episode.episode)
                  : ""),
            })
          }
        >
          <Play />
          {s.title}
        </button>
      ))}
      {open && (
        <small>
          Blender Foundation ·{" "}
          <a
            href={"https://creativecommons.org/licenses/" + open.license + "/"}
            target="_blank"
            rel="noreferrer"
          >
            CC {open.license.replace("/", " ").toUpperCase()}
          </a>{" "}
          ·{" "}
          <a
            style={{ display: "inline" }}
            target="_blank"
            rel="noreferrer"
            href={"https://video.blender.org/videos/watch/" + open.blenderId}
          >
            Blender Video
          </a>
        </small>
      )}
      {!sources.length && (
        <button className="primary" onClick={connect}>
          <Plus />
          Přidat doplněk
        </button>
      )}
      {preview && (
        <button
          className="soft"
          onClick={() =>
            actions.play({
              title: movie.name + " · Trailer",
              yt: trailer,
              ...preview,
            })
          }
        >
          <Play />
          Přehrát trailer
        </button>
      )}
      {external.map((s, i) => (
        <a
          key={i}
          className="soft"
          href={"https://www.youtube.com/watch?v=" + s.yt}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={18} />
          {s.title} na YouTube
        </a>
      ))}
    </div>
  );
}
export function Detail(props: Details & { back: () => void }) {
  const { movie, actions, back } = props;
  const { data, error } = useSWR(["detail", movie.id], () =>
    detail(movie.type, movie.id),
  );
  const [season, setSeason] = useState<number>(),
    [episode, setEpisode] = useState<Episode>();
  const m = data || movie;
  const seasons = Array.from(new Set(m.videos.map((v) => v.season))).sort(
    (a, b) => (a || 999) - (b || 999),
  );
  return (
    <section className="detail">
      <div className="hero">
        <Art src={m.background} />
        <button className="round back" aria-label="Zpět" onClick={back}>
          <ArrowLeft />
        </button>
        <div className="copy">
          <h1>{m.name}</h1>
          <p>
            {info(m)}
            {m.imdbRating && m.imdbRating !== "null"
              ? "   ·   IMDb " + m.imdbRating
              : ""}
          </p>
        </div>
        <Save movie={m} actions={actions} />
      </div>
      <div className="columns">
        <div className="stack">
          <p>{m.description}</p>
          {m.type === "series" && (
            <>
              {!seasons.length && (
                <p>
                  {error
                    ? "Epizody se nepodařilo načíst."
                    : data
                      ? "Žádné epizody."
                      : "Načítám epizody…"}
                </p>
              )}
              <div className="seasons">
                {seasons.map((n) => (
                  <button
                    key={n}
                    aria-pressed={n === (season ?? seasons[0])}
                    onClick={() => {
                      setSeason(n);
                      setEpisode(undefined);
                    }}
                  >
                    {n ? n + ". řada" : "Speciály"}
                  </button>
                ))}
              </div>
              {m.videos
                .filter((e) => e.season === (season ?? seasons[0]))
                .map((e) => (
                  <button
                    className="episode"
                    key={e.id}
                    aria-pressed={episode?.id === e.id}
                    onClick={() => {
                      setEpisode(e);
                      if (innerWidth < 800)
                        window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <strong>
                      {e.episode}. {e.name || e.title}
                    </strong>
                    <small>{e.overview}</small>
                  </button>
                ))}
            </>
          )}
        </div>
        {m.type === "series" && !episode ? (
          <p>Vyberte epizodu pro zobrazení zdrojů.</p>
        ) : (
          <StreamList {...props} movie={m} episode={episode} />
        )}
      </div>
    </section>
  );
}
