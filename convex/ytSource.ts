import { v } from "convex/values";
import { z } from "zod";
import {
  action,
  env,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";

type Track = { url: string; size: number; itag: number };
type Resolved = {
  video: Track;
  audio: Track;
  duration: number;
  expires: number;
};
const track = v.object({
  url: v.string(),
  size: v.number(),
  itag: v.number(),
});
const resolved = v.object({
  video: track,
  audio: track,
  duration: v.number(),
  expires: v.number(),
});

const trackSchema = z.object({
  url: z.string().url(),
  size: z.number().nonnegative().catch(0),
  itag: z.number().int(),
});
const resolvedSchema = z.object({
  video: trackSchema,
  audio: trackSchema,
  duration: z.number().nonnegative().catch(0),
  expires: z.number().optional(),
});

export const cached = internalQuery({
  args: { videoId: v.string() },
  handler: async ({ db }, { videoId }): Promise<Resolved | null> => {
    const row = await db
      .query("ytSource")
      .withIndex("by_video", (q) => q.eq("videoId", videoId))
      .unique();
    if (!row || row.expires <= Date.now()) return null;
    return row.data;
  },
});

export const store = internalMutation({
  args: { videoId: v.string(), data: resolved, expires: v.number() },
  handler: async ({ db }, { videoId, data, expires }) => {
    const row = await db
      .query("ytSource")
      .withIndex("by_video", (q) => q.eq("videoId", videoId))
      .unique();
    if (row) await db.patch(row._id, { data, expires });
    else await db.insert("ytSource", { videoId, data, expires });
  },
});

// Resolve once per video and cache the signed media-service URLs in Convex.
// The secret and googlevideo URLs never reach the browser directly.
export const resolve = action({
  args: { videoId: v.string() },
  handler: async (ctx, { videoId }): Promise<Resolved> => {
    if (!/^[\w-]{11}$/.test(videoId))
      throw Error("Neplatné ID videa YouTube.");
    const hit = await ctx.runQuery(internal.ytSource.cached, { videoId });
    if (hit && hit.expires > Date.now() + 60000) return hit;
    const base = env.TESLOS_MEDIA_URL?.replace(/\/+$/, "");
    const secret = env.TESLOS_MEDIA_SECRET;
    if (!base || !secret)
      throw Error("Služba pro přípravu YouTube videí není nakonfigurovaná.");
    let response: Response;
    try {
      response = await fetch(
        base + "/resolve?videoId=" + encodeURIComponent(videoId),
        {
          headers: { "x-teslos-secret": secret },
          signal: AbortSignal.timeout(30000),
        },
      );
    } catch {
      throw Error("Služba pro přípravu YouTube videí není dostupná.");
    }
    if (!response.ok) throw Error("Video YouTube se nepodařilo připravit.");
    const parsed = resolvedSchema.safeParse(await response.json());
    if (!parsed.success)
      throw Error("Služba vrátila neplatná data videa YouTube.");
    const expires = parsed.data.expires ?? Date.now() + 50 * 60 * 1000;
    const data: Resolved = {
      video: parsed.data.video,
      audio: parsed.data.audio,
      duration: parsed.data.duration,
      expires,
    };
    if (expires > Date.now() + 60000)
      await ctx.runMutation(internal.ytSource.store, {
        videoId,
        data,
        expires,
      });
    return data;
  },
});
