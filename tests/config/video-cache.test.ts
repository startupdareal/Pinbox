import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

// The landing page's video files (PRD 0003 Tech. §7, D66) and the mascot's SVGs (PRD 0007
// req. 1) are cached for a year. Only those two: pages and the rest of public/ keep Next's
// defaults.

describe("next.config headers", () => {
  it("caches /video/* and /mascot/* for a year, and nothing else", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const caching = rules.filter((rule) =>
      rule.headers.some((h) => h.key.toLowerCase() === "cache-control"),
    );
    expect(caching.map((rule) => rule.source)).toEqual(["/video/:path*", "/mascot/:path*"]);
    for (const rule of caching) {
      expect(rule.headers).toEqual([
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ]);
    }
  });
});
