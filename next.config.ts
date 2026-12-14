import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The board is the home screen. A config redirect, not a page calling redirect():
  // Cache Components tries to prerender pages, and a redirecting page logs an error.
  async redirects() {
    return [{ source: "/", destination: "/quadro", permanent: false }];
  },
  // Next serves public/ with max-age=0, so these get a year: a changed file gets a new
  // name, never a new body. The landing page's video, poster and captions (PRD 0003, D66),
  // and the mascot's generated SVGs (PRD 0007 req. 1).
  async headers() {
    return ["/video/:path*", "/mascot/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }));
  },
  // `next dev` only trusts localhost. To open it from another device on the network
  // (a phone on the same Wi-Fi), list this computer's address in .env.local, e.g.
  // ALLOWED_DEV_ORIGINS=192.168.0.10. Without it, the page never starts: in development
  // it waits for the dev server's live-reload connection, which Next refuses.
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean),
  partialPrefetching: true,
  logging: {
    // The dev server logs every request URL. Auth.js URLs carry one-time OAuth codes and
    // state (/api/auth/callback/google?code=…), which must not reach logs (PRD §7).
    // Development only: production doesn't log requests.
    incomingRequests: { ignore: [/^\/api\/auth\//] },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
