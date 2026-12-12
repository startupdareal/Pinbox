import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOW_UP_DAYS, FOLLOW_UP_DAYS, isFollowUpDays } from "./awaiting";

describe("follow-up wait (PRD 0005 req. 3, D89)", () => {
  it("offers 2, 3, 5 or 7 business days, 3 by default", () => {
    expect(FOLLOW_UP_DAYS).toEqual([2, 3, 5, 7]);
    expect(DEFAULT_FOLLOW_UP_DAYS).toBe(3);
    expect([1, 2, 3, 4, 5, 6, 7, 8].filter(isFollowUpDays)).toEqual([2, 3, 5, 7]);
  });
});
