import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows N a minute per key, then refuses until the minute is over", () => {
    const allow = createRateLimiter(3);
    expect([1, 2, 3, 4].map(() => allow("a", 1_000))).toEqual([true, true, true, false]);
    expect(allow("b", 1_000)).toBe(true);
    expect(allow("a", 60_999)).toBe(false);
    expect(allow("a", 61_000)).toBe(true);
  });

  it("keeps a bounded number of keys", () => {
    const allow = createRateLimiter(1, 60_000, 2);
    allow("a", 0);
    allow("b", 0);
    allow("c", 0); // drops "a"
    expect(allow("a", 1)).toBe(true);
  });
});
