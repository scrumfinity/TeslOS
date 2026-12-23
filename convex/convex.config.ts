import { defineApp } from "convex/server";
import { v } from "convex/values";
import betterAuth from "@convex-dev/better-auth/convex.config";
const app = defineApp({
  env: {
    BETTER_AUTH_URL: v.string(),
    BETTER_AUTH_SECRET: v.string(),
    GOOGLE_CLIENT_ID: v.optional(v.string()),
    GOOGLE_CLIENT_SECRET: v.optional(v.string()),
    TESLOS_MEDIA_URL: v.optional(v.string()),
    TESLOS_MEDIA_SECRET: v.optional(v.string()),
  },
});
app.use(betterAuth);
export default app;
