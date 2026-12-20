import { z } from "zod";
import {
  addonSchema,
  manifestUrl,
  movie,
  type Addon,
  type Movie,
  type WatchItem,
} from "../src/lib/media";
import { stremioApi } from "./stremioApi";

const descriptor = z.object({
  transportUrl: z.string(),
  manifest: z.object({
    name: z.string(),
    resources: z
      .array(z.union([z.string(), z.object({ name: z.string() })]))
      .default([]),
  }),
});
function parseAddon(input: unknown) {
  try {
    const { transportUrl, manifest } = descriptor.parse(input);
    const base = manifestUrl(transportUrl).slice(0, -14);
    const resources = manifest.resources.map((r) =>
      typeof r === "string" ? r : r.name,
    );
    const kind = resources.includes("stream")
      ? "Streamy"
      : resources.includes("catalog")
        ? "Katalog"
        : resources.includes("subtitles")
          ? "Titulky"
          : "Stremio";
    return { ...addonSchema.parse({ name: manifest.name, base }), kind };
  } catch {
    // One invalid manifest must not discard the rest of the collection.
    return;
  }
}
const libraryItem = z.object({
  _id: z.string().regex(/^tt\d+$/),
  name: z.string(),
  type: z.enum(["movie", "series"]),
  poster: z.string().nullish(),
  removed: z.boolean().optional(),
  temp: z.boolean().optional(),
  _mtime: z.string().nullish(),
  state: z
    .object({
      video_id: z.string().nullish(),
      videoId: z.string().nullish(),
      timeOffset: z.number().nonnegative(),
      duration: z.number().nonnegative().nullish(),
      lastWatched: z.string().nullish(),
    })
    .optional()
    .catch(undefined),
});
export async function profile(authKey: string) {
  function api(path: string, payload: object) {
    return stremioApi(path, { authKey, ...payload });
  }
  const [user, collection, titles] = await Promise.allSettled([
    api("getUser", { type: "GetUser" }).then((r) =>
      z.object({ email: z.string().optional(), _id: z.string() }).parse(r),
    ),
    api("addonCollectionGet", {
      type: "AddonCollectionGet",
      update: true,
    }).then((r) => z.object({ addons: z.array(z.unknown()) }).parse(r)),
    api("datastoreGet", { collection: "libraryItem", ids: [], all: true }).then(
      (r) => z.array(z.unknown()).parse(r),
    ),
  ]);
  if (user.status !== "fulfilled")
    throw Error("Stremio nepotvrdilo přihlášení.");
  const addons: (Addon & { kind: string })[] = [],
    library: Movie[] = [],
    watching: WatchItem[] = [],
    missing: string[] = [];
  if (collection.status === "fulfilled") {
    for (const item of collection.value.addons) {
      const addon = parseAddon(item);
      if (addon && !addons.some((a) => a.base === addon.base))
        addons.push(addon);
    }
  } else missing.push("doplňky");
  if (titles.status === "fulfilled") {
    for (const item of titles.value) {
      const data = libraryItem.safeParse(item).data;
      if (!data || (data.removed && !data.temp)) continue;
      const m = movie.parse({ ...data, id: data._id });
      if (!data.removed && !data.temp) library.push(m);
      const state = data.state;
      if (!state) continue;
      const videoId = state.video_id || state.videoId || m.id;
      if (
        videoId !== m.id &&
        !(videoId.startsWith(m.id + ":") && /^tt\d+:\d+:\d+$/.test(videoId))
      )
        continue;
      // Keep completion timestamps so an older local position cannot revive a finished title.
      watching.push({
        movie: m,
        videoId,
        position: state.timeOffset / 1000,
        duration: (state.duration ?? 0) / 1000,
        updated: Date.parse(state.lastWatched || data._mtime || "") || 0,
      });
    }
  } else missing.push("knihovnu");
  return {
    name: user.value.email || "Stremio",
    addons,
    library,
    watching,
    missing,
    id: user.value._id,
  };
}
