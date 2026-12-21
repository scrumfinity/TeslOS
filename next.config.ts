import type { NextConfig } from "next";
export default {
  devIndicators: false,
  images: {
    remotePatterns: [new URL("https://yt3.ggpht.com/*")],
    maximumRedirects: 0,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-src 'none'; object-src 'none'",
          },
          { key: "Permissions-Policy", value: "picture-in-picture=()" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
} satisfies NextConfig;
