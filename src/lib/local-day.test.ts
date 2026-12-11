import { describe, expect, it } from "vitest";
import { addDays, daysBetween, localDay, mondayOf, weekday } from "./local-day";

describe("local days", () => {
  it("takes the day in the user's time zone", () => {
    expect(localDay(new Date("2026-12-11T02:30:00Z"), "America/Sao_Paulo")).toBe("2026-12-10");
    expect(localDay(new Date("2026-12-11T02:30:00Z"), "Europe/Lisbon")).toBe("2026-12-11");
  });

  it("adds days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-12-01", "2026-12-11")).toBe(10);
  });

  it("finds the Monday of a week", () => {
    expect(weekday("2026-12-11")).toBe(5); // Friday
    expect(mondayOf("2026-12-11")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // Sunday
  });
});
