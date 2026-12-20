import { z } from "zod";
import { type Addon, type Movie, type WatchItem } from "./media";

const device = "https://link.stremio.com";
const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);
const requestOptions = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
  cache: "no-store",
  redirect: "error",
} as const;
async function request(url: string, signal: AbortSignal) {
  const r = await fetch(url, {
    ...requestOptions,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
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
  return authKey;
}

export type StremioAccount = {
  id: string;
  name: string;
  device: boolean;
  addons: (Addon & { kind: string })[];
  library: Movie[];
  watching: WatchItem[];
  missing: string[];
};
export type StremioTask = "sync" | "connect" | "disconnect" | "save";
export async function stremioSession(
  owner: string | null,
  task: StremioTask,
  previous?: StremioAccount | null,
  authKey?: string,
): Promise<StremioAccount | null> {
  const response = await fetch("/api/auth/stremio/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify({ owner, task, authKey }),
    signal: AbortSignal.timeout(24000),
  });
  if (!response.ok) throw Error("Stremio neodpovídá.");
  const current: StremioAccount | null = await response.json();
  if (current && previous && previous.id === current.id && task !== "connect") {
    if (current.missing.includes("doplňky")) current.addons = previous.addons;
    if (current.missing.includes("knihovnu")) {
      current.library = previous.library;
      current.watching = previous.watching;
    }
  }
  return current;
}
