import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
export default defineSchema({
  pairing: defineTable({
    code: v.string(),
    proof: v.string(),
    expires: v.number(),
    state: v.union(
      v.literal("waiting"),
      v.literal("approved"),
      v.literal("denied"),
    ),
    owner: v.optional(v.string()),
  })
    .index("by_code", ["code"])
    .index("by_proof", ["proof"])
    .index("by_expiry", ["expires"]),
  stremio: defineTable({
    owner: v.string(),
    data: v.string(),
  }).index("by_owner", ["owner"]),
  addons: defineTable({
    owner: v.string(),
    id: v.string(),
    data: v.string(),
  }).index("by_owner", ["owner", "id"]),
  ytSource: defineTable({
    videoId: v.string(),
    data: v.object({
      video: v.object({
        url: v.string(),
        size: v.number(),
        itag: v.number(),
      }),
      audio: v.object({
        url: v.string(),
        size: v.number(),
        itag: v.number(),
      }),
      duration: v.number(),
      expires: v.number(),
    }),
    expires: v.number(),
  }).index("by_video", ["videoId"]),
});
