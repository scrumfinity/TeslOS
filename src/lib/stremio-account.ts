import { z } from "zod";
import { addonSchema, movie, type Addon, type Movie } from "./media";

// Keep device authorization in the tab. Neither the Stremio password nor its
// session key goes through the TeslOS backend or persistent browser storage.
const device = "https://link.stremio.com";
const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);
const requestOptions = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
  cache: "no-store",
  redirect: "error",
} as const;
async function request(url: string, signal: AbortSignal, body?: object) {
  const r = await fetch(url, {
    ...requestOptions,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok) throw Error("Stremio neodpovídá.");
  return z
    .object({
      result: z.unknown().optional(),
      error: z.object({ code: z.number() }).optional(),
    })
    .parse(await r.json());
}
export async function beginStremio(signal: AbortSignal) {
  const { result } = await request(
    device + "/api/v2/create?type=Create",
    signal,
  );
  const { code, link } = z
    .object({ code: codeSchema, link: z.string() })
    .parse(result);
  if (link !== device + "/" + code) throw Error("Neplatná adresa přihlášení.");
  return { code, link };
}
export type StremioAccount = {
  name: string;
  addons: Addon[];
  library: Movie[];
  missing: string[];
  refresh: (signal: AbortSignal) => Promise<StremioAccount>;
};
function parseAddon(input: unknown) {
  const descriptor = z
    .object({
      transportUrl: z.string(),
      manifest: z.object({
        name: z.string(),
        resources: z.array(
          z.union([z.string(), z.object({ name: z.string() })]),
        ),
      }),
    })
    .safeParse(input);
  if (!descriptor.success) return;
  const { transportUrl, manifest } = descriptor.data;
  if (
    !transportUrl.endsWith("/manifest.json") ||
    !manifest.resources.some(
      (r) => (typeof r === "string" ? r : r.name) === "stream",
    )
  )
    return;
  return addonSchema.safeParse({
    name: manifest.name,
    base: transportUrl.slice(0, -14),
  }).data;
}
const libraryItem = z.object({
  _id: z.string().regex(/^tt\d+$/),
  name: z.string(),
  type: z.enum(["movie", "series"]),
  poster: z.string().nullish(),
  removed: z.literal(false),
  temp: z.literal(false).optional(),
});
async function profile(
  authKey: string,
  signal: AbortSignal,
): Promise<StremioAccount> {
  async function api(path: string, payload: object) {
    const response = await request("https://api.strem.io/api/" + path, signal, {
      authKey,
      ...payload,
    });
    if (response.error) throw Error("Stremio odmítlo požadavek.");
    return response.result;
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
  const addons: Addon[] = [],
    library: Movie[] = [],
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
      if (data) library.push(movie.parse({ ...data, id: data._id }));
    }
  } else missing.push("knihovnu");
  return {
    name: user.value.email || "Stremio",
    addons,
    library,
    missing,
    refresh: (next) => profile(authKey, next),
  };
}
export async function checkStremio(code: string, signal: AbortSignal) {
  const response = await request(
    device + "/api/v2/read?type=Read&code=" + codeSchema.parse(code),
    signal,
  );
  // An unconfirmed code also returns 101. The caller limits the polling lifetime.
  if (response.error?.code === 101) return null;
  const { authKey } = z
    .object({ authKey: z.string().min(1) })
    .parse(response.result);
  return profile(authKey, signal);
}
