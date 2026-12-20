import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";
export const googleEnabled = process.env.GOOGLE_ENABLED === "true";
export function getAuth() {
  const localQA = process.env.TESLOS_E2E === "1";
  return convexBetterAuthNextJs({
    convexUrl: localQA
      ? "http://127.0.0.1:3550"
      : process.env.NEXT_PUBLIC_CONVEX_URL!,
    convexSiteUrl: localQA
      ? "http://127.0.0.1:3551"
      : process.env.NEXT_PUBLIC_CONVEX_SITE_URL!,
  }).handler;
}
