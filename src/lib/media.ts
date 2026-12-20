import { z } from "zod";
export const cinemeta = "https://v3-cinemeta.strem.io";
const https = z.url({ protocol: /^https$/ }).refine((value) => {
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
});
export const addonSchema = z.object({
  name: z.string().trim().min(1).max(120),
  base: https.refine(
    (s) => s.length < 4096 && !s.includes("?") && !s.includes("#"),
  ),
});
export type Addon = z.infer<typeof addonSchema>;
const youtubeID = z.string().regex(/^[\w-]{11}$/);
const id = z.string().regex(/^[\w:-]+$/);
const episode = z.object({
  id,
  season: z.number(),
  episode: z.number(),
  title: z.string().optional(),
  name: z.string().optional(),
  overview: z.string().nullish(),
  thumbnail: https.nullish().catch(undefined),
});
const movie = z.object({
  id,
  type: z.enum(["movie", "series"]),
  name: z.string(),
  poster: https.nullish().catch(undefined),
  background: https.nullish().catch(undefined),
  releaseInfo: z.string().nullish(),
  year: z.coerce.string().optional(),
  description: z.string().nullish(),
  runtime: z.string().nullish(),
  imdbRating: z.coerce.string().optional(),
  genres: z.array(z.string()).nullish(),
  genre: z.array(z.string()).nullish(),
  videos: z.array(episode).catch([]),
  trailers: z.array(z.object({ source: youtubeID })).catch([]),
  trailerStreams: z.array(z.object({ ytId: youtubeID })).catch([]),
});
export type Movie = z.infer<typeof movie>;
export type Source = {
  title: string;
  video?: string;
  audio?: string;
  yt?: string;
};
export type Episode = z.infer<typeof episode>;
export const openFilms: Record<string, Source> = {
  tt1254207: {
    title: "Big Buck Bunny",
    video:
      "https://upload.wikimedia.org/wikipedia/commons/8/88/Big_Buck_Bunny_alt.webm",
  },
  tt0807840: {
    title: "Elephants Dream",
    video:
      "https://upload.wikimedia.org/wikipedia/commons/a/a2/Elephants_Dream_%282006%29.webm",
  },
};
async function json(url: string) {
  const result = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(14000),
  });
  if (!result.ok) throw Error("Zdroj není dostupný.");
  return result.json();
}
export async function loadAddon(address: string): Promise<Addon> {
  const url = new URL(address.trim().replace(/^stremio:\/\//i, "https://"));
  if (
    !https.safeParse(url.href).success ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith("/manifest.json")
  )
    throw Error();
  const data = await json(url.href);
  const manifest = z
    .object({
      name: z.string(),
      resources: z.array(z.union([z.string(), z.object({ name: z.string() })])),
    })
    .parse(data);
  if (
    !manifest.resources.some(
      (r) => (typeof r === "string" ? r : r.name) === "stream",
    )
  )
    throw Error();
  return addonSchema.parse({
    name: manifest.name,
    base: url.href.slice(0, -14),
  });
}
export async function catalog(path: string) {
  const data = await json(cinemeta + "/catalog/" + path + ".json");
  return z
    .object({ metas: z.array(z.unknown()) })
    .parse(data)
    .metas.flatMap((item) => {
      const result = movie.safeParse(item);
      return result.success ? [result.data] : [];
    })
    .slice(0, 32);
}
export async function detail(type: Movie["type"], key: string) {
  const data = await json(
    cinemeta + "/meta/" + type + "/" + id.parse(key) + ".json",
  );
  return movie.parse(data.meta);
}
export async function streams(
  addon: Addon,
  type: Movie["type"],
  key: string,
): Promise<Source[]> {
  const data = await json(
    addon.base + "/stream/" + type + "/" + id.parse(key) + ".json",
  );
  const list = z
    .array(
      z.object({
        url: z.string().optional(),
        ytId: z.string().optional(),
        title: z.string().optional(),
        name: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .parse(data.streams);
  return list.flatMap((s): Source[] => {
    const title = [addon.name, s.name, s.title || s.description]
      .filter(Boolean)
      .join(" · ");
    if (https.safeParse(s.url).success) return [{ title, video: s.url }];
    if (youtubeID.safeParse(s.ytId).success) return [{ title, yt: s.ytId }];
    return [];
  });
}
export function youtubeLink(input: string) {
  const value = input.trim();
  if (youtubeID.safeParse(value).success) return value;
  try {
    const u = new URL(value);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    const [, prefix, key] = u.pathname.split("/");
    const candidate =
      host === "youtu.be"
        ? prefix
        : host === "youtube.com" || host === "youtube-nocookie.com"
          ? prefix === "watch"
            ? u.searchParams.get("v")
            : ["shorts", "embed", "live"].includes(prefix)
              ? key
              : null
          : null;
    return youtubeID.safeParse(candidate).data;
  } catch {
    return undefined;
  }
}
export function directLink(input: string) {
  return https.safeParse(input.trim()).data;
}
