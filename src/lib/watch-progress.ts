import { movie, type Movie, type WatchItem } from "./media";

export function historyFor(owner: string | null, account?: string) {
  return "teslos.watching." + JSON.stringify([owner, account ?? null]);
}

export function readHistory(key: string): WatchItem[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row) => {
      const item = movie.safeParse(row?.movie).data;
      if (
        !item ||
        typeof row.videoId !== "string" ||
        ![row.position, row.duration, row.updated].every(Number.isFinite)
      )
        return [];
      return [{ ...row, movie: item }];
    });
  } catch {
    return [];
  }
}

export function continueWatching(local: WatchItem[], remote: WatchItem[] = []) {
  const latest = new Map<string, WatchItem>();
  for (const item of [...local, ...remote]) {
    const old = latest.get(item.movie.id);
    if (!old || item.updated > old.updated) latest.set(item.movie.id, item);
  }
  return Array.from(latest.values())
    .filter(
      (item) =>
        item.position > 0 && (!item.duration || item.position < item.duration),
    )
    .sort((a, b) => b.updated - a.updated);
}

export function remember(
  key: string,
  m: Movie,
  videoId: string,
  position: number,
  duration: number,
  ended: boolean,
) {
  const record: WatchItem = {
    movie: movie.parse({
      id: m.id,
      type: m.type,
      name: m.name,
      poster: m.poster,
    }),
    videoId,
    position: ended ? 0 : position,
    duration,
    updated: Date.now(),
  };
  // Never persist a playback URL, tracker, token or add-on configuration.
  const items = [
    record,
    ...readHistory(key).filter((item) => item.movie.id !== m.id),
  ];
  localStorage.setItem(key, JSON.stringify(items.slice(0, 100)));
}
