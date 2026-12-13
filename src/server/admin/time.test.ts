import { describe, expect, it } from "vitest";
import { addDays, adminDay, dayStart, weekStartDay } from "./time";

describe("admin time (São Paulo, weeks from Monday)", () => {
  it("reads the São Paulo date, not UTC's", () => {
    expect(adminDay(new Date("2026-12-14T02:30:00Z"))).toBe("2026-12-13"); // 23:30 in SP
    expect(adminDay(new Date("2026-12-14T03:30:00Z"))).toBe("2026-12-14"); // 00:30 in SP
  });

  it("finds the Monday of a week", () => {
    expect(weekStartDay("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStartDay("2026-12-14")).toBe("2026-12-14"); // Monday
    expect(weekStartDay("2026-12-16")).toBe("2026-12-14");
    expect(weekStartDay("2027-01-01")).toBe("2026-12-28");
  });

  it("adds days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("starts a day at São Paulo midnight", () => {
    expect(dayStart("2026-12-14").toISOString()).toBe("2026-12-14T03:00:00.000Z");
  });
});
