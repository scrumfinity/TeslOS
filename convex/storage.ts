import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
export const list = internalQuery({
  args: { owner: v.string() },
  handler: async ({ db }, { owner }) =>
    (
      await db
        .query("addons")
        .withIndex("by_owner", (q) => q.eq("owner", owner))
        .collect()
    ).map((row) => row.data),
});
export const change = internalMutation({
  args: { owner: v.string(), id: v.string(), data: v.string() },
  handler: async ({ db }, args) => {
    const rows = await db
      .query("addons")
      .withIndex("by_owner", (q) => q.eq("owner", args.owner))
      .collect();
    const old = rows.find((r) => r.id === args.id);
    if (old) await db.delete(old._id);
    else if (rows.length >= 12) return false;
    if (args.data) await db.insert("addons", args);
    return true;
  },
});
export const start = internalMutation({
  args: {
    previous: v.string(),
    code: v.string(),
    proof: v.string(),
    expires: v.number(),
  },
  handler: async ({ db }, { previous, ...args }) => {
    const old = await db
      .query("pairing")
      .withIndex("by_proof", (q) => q.eq("proof", previous))
      .first();
    if (old) await db.delete(old._id);
    const expired = await db
      .query("pairing")
      .withIndex("by_expiry", (q) => q.lte("expires", Date.now()))
      .take(50);
    for (const r of expired) await db.delete(r._id);
    await db.insert("pairing", { ...args, state: "waiting" });
  },
});
export const decide = internalMutation({
  args: {
    code: v.string(),
    owner: v.string(),
    state: v.union(v.literal("approved"), v.literal("denied")),
  },
  handler: async ({ db }, args) => {
    const row = await db
      .query("pairing")
      .withIndex("by_code", (q) => q.eq("code", args.code))
      .unique();
    if (!row || row.expires <= Date.now() || row.state !== "waiting")
      return "expired";
    await db.patch(row._id, args);
    return args.state;
  },
});
export const claim = internalMutation({
  args: { code: v.string(), proof: v.string() },
  handler: async ({ db }, { code, proof }) => {
    const row = await db
      .query("pairing")
      .withIndex("by_code", (q) => q.eq("code", code))
      .unique();
    if (!row || row.proof !== proof || row.expires <= Date.now()) return null;
    if (row.state !== "waiting") await db.delete(row._id);
    return { state: row.state, owner: row.owner };
  },
});

export const stremioLink = internalQuery({
  args: { owner: v.string() },
  handler: async ({ db }, { owner }) =>
    (
      await db
        .query("stremio")
        .withIndex("by_owner", (q) => q.eq("owner", owner))
        .unique()
    )?.data ?? null,
});
export const setStremio = internalMutation({
  args: { owner: v.string(), data: v.union(v.string(), v.null()) },
  handler: async ({ db }, { owner, data }) => {
    const row = await db
      .query("stremio")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .unique();
    if (data === null) {
      if (row) await db.delete("stremio", row._id);
    } else if (row) await db.patch("stremio", row._id, { data });
    else await db.insert("stremio", { owner, data });
  },
});
