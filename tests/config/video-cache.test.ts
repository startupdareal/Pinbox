import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

// The landing page's video files are cached for a year (PRD 0003 Tech. §7, D66). Only
// /video/* gets it: pages and everything else in public/ keep Next's defaults.

describe("next.config headers", () => {
  it("caches /video/* for a year, and nothing else", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const caching = rules.filter((rule) =>
      rule.headers.some((h) => h.key.toLowerCase() === "cache-control"),
    );
    expect(caching).toHaveLength(1);
    expect(caching[0].source).toBe("/video/:path*");
    expect(caching[0].headers).toEqual([
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ]);
  });
});
