import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The board is the home screen. A config redirect, not a page calling redirect():
  // Cache Components tries to prerender pages, and a redirecting page logs an error.
  async redirects() {
    return [{ source: "/", destination: "/quadro", permanent: false }];
  },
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
