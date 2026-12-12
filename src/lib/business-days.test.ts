import { describe, expect, it } from "vitest";
import { addBusinessDays, calendarDaysSince } from "./business-days";

const SP = "America/Sao_Paulo"; // UTC−3, no DST
const TOKYO = "Asia/Tokyo"; // UTC+9
const NY = "America/New_York"; // DST: −5 in winter, −4 in summer

const at = (iso: string) => new Date(iso);

describe("addBusinessDays (PRD 0005 req. 13, D105)", () => {
  it("keeps the local time and skips the weekend: Friday 18:00 + 3 is Wednesday 18:00", () => {
    // Friday 2026-12-04 18:00 in São Paulo = 21:00 UTC.
    expect(addBusinessDays(at("2026-12-04T21:00:00Z"), 3, SP).toISOString()).toBe(
      "2026-12-09T21:00:00.000Z",
    );
  });

  it("counts within the week", () => {
    // Wednesday 03/12 14:00 local + 3 = Monday 08/12 14:00.
    expect(addBusinessDays(at("2026-12-03T17:00:00Z"), 3, SP).toISOString()).toBe(
      "2026-12-08T17:00:00.000Z",
    );
    // Monday + 2 = Wednesday; Monday + 5 = next Monday; Monday + 7 = next Wednesday.
    const monday = at("2026-12-07T12:00:00Z");
    expect(addBusinessDays(monday, 2, SP).toISOString().slice(0, 10)).toBe("2026-12-09");
    expect(addBusinessDays(monday, 5, SP).toISOString().slice(0, 10)).toBe("2026-12-14");
    expect(addBusinessDays(monday, 7, SP).toISOString().slice(0, 10)).toBe("2026-12-16");
  });

  it("starts a weekend send from Monday", () => {
    // Saturday 10:00 + 1 = Monday 10:00; Sunday 22:00 + 3 = Wednesday 22:00.
    expect(addBusinessDays(at("2026-12-05T13:00:00Z"), 1, SP).toISOString()).toBe(
      "2026-12-07T13:00:00.000Z",
    );
    expect(addBusinessDays(at("2026-12-07T01:00:00Z"), 3, SP).toISOString()).toBe(
      "2026-12-10T01:00:00.000Z",
    );
  });

  it("decides the weekday in the user's zone, not in UTC", () => {
    // 2026-12-04 23:30 UTC is Friday 20:30 in São Paulo but Saturday 08:30 in Tokyo.
    const instant = at("2026-12-04T23:30:00Z");
    // São Paulo: Friday + 1 = Monday 20:30 local.
    expect(addBusinessDays(instant, 1, SP).toISOString()).toBe("2026-12-07T23:30:00.000Z");
    // Tokyo: Saturday + 1 = Monday 08:30 local = Sunday 23:30 UTC.
    expect(addBusinessDays(instant, 1, TOKYO).toISOString()).toBe("2026-12-06T23:30:00.000Z");
  });

  it("keeps the wall-clock time across a DST change", () => {
    // Friday 2026-03-06 09:00 in New York (EST, −5) + 3 = Wednesday 03-11 09:00 (EDT, −4).
    expect(addBusinessDays(at("2026-03-06T14:00:00Z"), 3, NY).toISOString()).toBe(
      "2026-03-11T13:00:00.000Z",
    );
  });

  it("keeps seconds and milliseconds", () => {
    expect(addBusinessDays(at("2026-12-08T12:34:56.789Z"), 2, SP).toISOString()).toBe(
      "2026-12-10T12:34:56.789Z",
    );
  });
});

describe("calendarDaysSince", () => {
  it("counts local calendar days, never below 0", () => {
    const sent = at("2026-12-03T17:00:00Z"); // 03/12 14:00 in São Paulo
    expect(calendarDaysSince(sent, at("2026-12-09T15:00:00Z"), SP)).toBe(6);
    // 02:30 UTC on the 4th is still the 3rd in São Paulo.
    expect(calendarDaysSince(sent, at("2026-12-04T02:30:00Z"), SP)).toBe(0);
    expect(calendarDaysSince(sent, at("2026-12-04T03:30:00Z"), SP)).toBe(1);
    expect(calendarDaysSince(sent, at("2026-12-01T00:00:00Z"), SP)).toBe(0);
  });
});
