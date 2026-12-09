import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The board is the home screen. A config redirect, not a page calling redirect():
  // Cache Components tries to prerender pages, and a redirecting page logs an error.
  async redirects() {
    return [{ source: "/", destination: "/quadro", permanent: false }];
  },
  partialPrefetching: true,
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
