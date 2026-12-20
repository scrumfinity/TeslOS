import { httpRouter } from "convex/server";
import { createClient } from "@convex-dev/better-auth";
import { components, internal } from "./_generated/api";
import { httpAction, env } from "./_generated/server";
import type { DataModel } from "./_generated/dataModel";
import { betterAuth } from "better-auth/minimal";
import { profile } from "./stremio";
import {
  createAuthEndpoint,
  sessionMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";

import { symmetricEncrypt, symmetricDecrypt } from "better-auth/crypto";
import { addonSchema } from "../src/lib/media";
import { z } from "zod";

const component = createClient<DataModel>(components.betterAuth);
const hex = (buf: Uint8Array) =>
  Array.from(buf, (n) => n.toString(16).padStart(2, "0")).join("");
const random = (size: number) =>
  hex(crypto.getRandomValues(new Uint8Array(size)));
const digest = async (value: string) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
const handle = httpAction(async (action, req) => {
  const googleEnabled = Boolean(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
  );
  const lifetime = 300;
  const pairCookie = "teslos.display";

  const baseURL = env.BETTER_AUTH_URL;
  if (!baseURL || (env.BETTER_AUTH_SECRET?.length ?? 0) < 32)
    throw Error("Nastavte BETTER_AUTH_URL a BETTER_AUTH_SECRET podle README.");
  const origin = new URL(baseURL).origin;
  const secure = origin.startsWith("https:");
  if (!secure && !["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
    throw Error("Mimo localhost použijte HTTPS.");
  const cookie = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/api/auth/pair",
    maxAge: lifetime,
  };
  const auth = betterAuth({
    appName: "TeslOS",
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: component.adapter(action),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    account: { accountLinking: { enabled: false } },
    socialProviders: googleEnabled
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
          },
        }
      : {},
    rateLimit: {
      storage: "database",
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/pair/start": { window: 60, max: 10 },
        "/pair/decide": { window: 60, max: 10 },
      },
    },
    plugins: [
      {
        id: "display",
        endpoints: {
          stremioSession: createAuthEndpoint(
            "/stremio/session",
            {
              method: "POST",
              body: z.object({
                owner: z.string().nullable(),
                task: z.enum(["sync", "connect", "disconnect", "save"]),
                authKey: z.string().min(1).max(1024).optional(),
              }),
            },
            async (ctx) => {
              ctx.setHeader("Cache-Control", "private, no-store");
              if (ctx.headers?.get("origin") !== origin)
                throw ctx.error("FORBIDDEN");
              const session = await getSessionFromCtx(ctx);
              const owner = session?.user.id ?? null;
              const { task, authKey } = ctx.body;
              if (owner !== ctx.body.owner) throw ctx.error("CONFLICT");

              const name = "teslos.stremio";
              const device = ctx.getCookie(name);
              const saved = owner
                ? await action.runQuery(internal.storage.stremioLink, { owner })
                : null;
              const options = { ...cookie, path: "/api/auth/stremio" };
              const clearDevice = () =>
                ctx.setCookie(name, "", { ...options, maxAge: 0 });
              if (task === "disconnect") {
                if (saved && owner)
                  await action.runMutation(internal.storage.setStremio, {
                    owner,
                    data: null,
                  });
                else clearDevice();
                return ctx.json(null);
              }
              if (task === "save" && (!owner || saved || !device))
                throw ctx.error("CONFLICT");
              const data = saved || device;
              if (task === "sync" && !data) return ctx.json(null);
              if (task === "connect" && !authKey)
                throw ctx.error("BAD_REQUEST");
              // Bind ciphertext to the owner and purpose, including guest cookies.
              const keyFor = (id: string | null) =>
                digest(JSON.stringify([ctx.context.secret, "stremio", id]));
              try {
                const token =
                  task === "connect"
                    ? authKey!
                    : await symmetricDecrypt({
                        key: await keyFor(saved ? owner : null),
                        data: data!,
                      });
                const account = await profile(token);
                const write = task === "connect" || task === "save";
                if (write) {
                  const encrypted = await symmetricEncrypt({
                    key: await keyFor(owner),
                    data: token,
                  });
                  if (owner) {
                    await action.runMutation(internal.storage.setStremio, {
                      owner,
                      data: encrypted,
                    });
                    if (task === "save") clearDevice();
                  } else
                    ctx.setCookie(name, encrypted, {
                      ...options,
                      maxAge: 30 * 86400,
                    });
                }
                return ctx.json({
                  ...account,
                  device: write ? !owner : !saved,
                });
              } catch {
                throw ctx.error("BAD_GATEWAY");
              }
            },
          ),
          listAddons: createAuthEndpoint(
            "/addons/list",
            { method: "GET", use: [sessionMiddleware] },
            async (ctx) => {
              const rows = await action.runQuery(internal.storage.list, {
                owner: ctx.context.session.user.id,
              });
              const list = await Promise.all(
                rows.map(async (row) =>
                  addonSchema.parse(
                    JSON.parse(
                      await symmetricDecrypt({
                        key: ctx.context.secret,
                        data: row,
                      }),
                    ),
                  ),
                ),
              );
              return ctx.json(list);
            },
          ),
          changeAddon: createAuthEndpoint(
            "/addons/change",
            {
              method: "POST",
              use: [sessionMiddleware],
              body: z.object({ addon: addonSchema, remove: z.boolean() }),
            },
            async (ctx) => {
              if (ctx.headers?.get("origin") !== origin)
                return ctx.json({ ok: false }, { status: 403 });
              const { addon, remove } = ctx.body;
              const owner = ctx.context.session.user.id;
              const id = await digest(owner + addon.base);
              const data = remove
                ? ""
                : await symmetricEncrypt({
                    key: ctx.context.secret,
                    data: JSON.stringify(addon),
                  });
              if (
                !(await action.runMutation(internal.storage.change, {
                  owner,
                  id,
                  data,
                }))
              )
                return ctx.json({ ok: false }, { status: 400 });
              return ctx.json({ ok: true });
            },
          ),
          startPair: createAuthEndpoint(
            "/pair/start",
            { method: "POST" },
            async (ctx) => {
              if (ctx.headers?.get("origin") !== origin)
                return ctx.json({ state: "invalid" }, { status: 403 });
              const previous = ctx.getCookie(pairCookie);
              const code = random(16),
                proof = random(32);
              const expires = Date.now() + lifetime * 1000;
              await action.runMutation(internal.storage.start, {
                previous: await digest(previous ?? ""),
                code: await digest(code),
                proof: await digest(proof),
                expires,
              });
              ctx.setCookie(pairCookie, proof, cookie);
              return ctx.json({
                code,
                url: origin + "/pair?code=" + code,
                expires,
              });
            },
          ),
          decidePair: createAuthEndpoint(
            "/pair/decide",
            {
              method: "POST",
              use: [sessionMiddleware],
              body: z.object({
                code: z.string().regex(/^[a-f0-9]{32}$/),
                approve: z.boolean(),
              }),
            },
            async (ctx) => {
              if (ctx.headers?.get("origin") !== origin)
                return ctx.json({ state: "invalid" }, { status: 403 });
              const { code, approve } = ctx.body;
              const state = approve ? "approved" : "denied";
              const result = await action.runMutation(internal.storage.decide, {
                state,
                owner: ctx.context.session.user.id,
                code: await digest(code),
              });
              return ctx.json({ state: result });
            },
          ),
          pollPair: createAuthEndpoint(
            "/pair/poll",
            { method: "POST", body: z.object({ code: z.string().length(32) }) },
            async (ctx) => {
              const proof = ctx.getCookie(pairCookie);
              if (!proof || ctx.headers?.get("origin") !== origin)
                return ctx.json({ state: "expired" });
              // Atomically consume the approval before issuing an independent session.
              const row = await action.runMutation(internal.storage.claim, {
                code: await digest(ctx.body.code),
                proof: await digest(proof),
              });
              if (!row || row.state === "waiting")
                return ctx.json({ state: row ? "waiting" : "expired" });
              ctx.setCookie(pairCookie, "", { ...cookie, maxAge: 0 });
              if (row.state !== "approved")
                return ctx.json({ state: "denied" });
              const user = await ctx.context.internalAdapter.findUserById(
                String(row.owner),
              );
              if (!user) return ctx.json({ state: "expired" });
              const session = await ctx.context.internalAdapter.createSession(
                user.id,
              );
              await setSessionCookie(ctx, { session, user });
              return ctx.json({ state: "connected" });
            },
          ),
        },
      },
    ],
  });
  return auth.handler(req);
});
const http = httpRouter();
http.route({ pathPrefix: "/api/auth/", method: "POST", handler: handle });
http.route({ pathPrefix: "/api/auth/", method: "GET", handler: handle });
export default http;
