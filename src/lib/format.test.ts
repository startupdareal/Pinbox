import { describe, expect, it } from "vitest";
import {
  calendarDaysBetween,
  formatAgoInline,
  formatBRL,
  formatDateRange,
  formatDayMonth,
  formatDueDate,
  formatHourShort,
  formatLongDate,
  formatNumber,
  formatRelative,
  formatTime,
  initials,
} from "./format";

const SP = "America/Sao_Paulo"; // UTC-3, no daylight saving
const TOKYO = "Asia/Tokyo"; // UTC+9

// Wednesday 9 December 2026, 15:30 in São Paulo.
const now = new Date("2026-12-09T18:30:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
const hoursAgo = (h: number) => minutesAgo(h * 60);

describe("formatLongDate", () => {
  it("writes the board heading with a capital weekday", () => {
    expect(formatLongDate(now, SP)).toBe("Quarta-feira, 9 de dezembro");
  });

  it("uses the user's time zone, not the server's", () => {
    // 23:30 in São Paulo on the 9th is already the 10th in Tokyo.
    const lateEvening = new Date("2026-12-10T02:30:00Z");
    expect(formatLongDate(lateEvening, SP)).toBe("Quarta-feira, 9 de dezembro");
    expect(formatLongDate(lateEvening, TOKYO)).toBe("Quinta-feira, 10 de dezembro");
  });
});

describe("formatDayMonth and formatDueDate", () => {
  it("writes DD/MM", () => {
    expect(formatDayMonth(new Date("2026-12-14T15:00:00Z"), SP)).toBe("14/12");
  });

  it("adds the year only when it differs from now's", () => {
    expect(formatDayMonth(new Date("2026-03-02T15:00:00Z"), SP, now)).toBe("02/03");
    expect(formatDayMonth(new Date("2025-12-28T15:00:00Z"), SP, now)).toBe("28/12/2025");
  });

  it("shows a due date (Postgres DATE, midnight UTC) as the same day everywhere", () => {
    const due = new Date("2026-12-14T00:00:00Z");
    expect(formatDueDate(due)).toBe("14/12");
    // Formatting it in São Paulo would wrongly show the 13th; formatDueDate avoids that.
    expect(formatDayMonth(due, SP)).toBe("13/12");
  });
});

describe("times", () => {
  it("writes 24-hour times", () => {
    expect(formatTime(now, SP)).toBe("15:30");
    expect(formatTime(new Date("2026-12-09T12:05:00Z"), SP)).toBe("09:05");
  });

  it("writes short hours as in 'Desde ontem, 18h'", () => {
    expect(formatHourShort(new Date("2026-12-08T21:00:00Z"), SP)).toBe("18h");
    expect(formatHourShort(new Date("2026-12-08T21:30:00Z"), SP)).toBe("18h30");
    expect(formatHourShort(new Date("2026-12-09T11:00:00Z"), SP)).toBe("8h");
  });
});

describe("calendarDaysBetween", () => {
  it("counts calendar days in the given time zone", () => {
    expect(calendarDaysBetween(hoursAgo(1), now, SP)).toBe(0);
    // 02:00 UTC on the 9th is 23:00 on the 8th in São Paulo.
    expect(calendarDaysBetween(new Date("2026-12-09T02:00:00Z"), now, SP)).toBe(1);
    expect(calendarDaysBetween(new Date("2026-11-30T15:00:00Z"), now, SP)).toBe(9);
  });
});

describe("formatRelative (note labels)", () => {
  it.each([
    [minutesAgo(0), "agora"],
    [minutesAgo(0.5), "agora"],
    [minutesAgo(1), "há 1 min"],
    [minutesAgo(59), "há 59 min"],
    [hoursAgo(1), "há 1 h"],
    [hoursAgo(2), "há 2 h"],
    [hoursAgo(5.9), "há 5 h"],
    [hoursAgo(6), "Hoje"], // 09:30 the same day
    [new Date("2026-12-09T03:30:00Z"), "Hoje"], // 00:30 in São Paulo
    [new Date("2026-12-09T02:59:00Z"), "Ontem"], // 23:59 the day before
    [new Date("2026-12-08T03:00:00Z"), "Ontem"], // 00:00 the day before
    [new Date("2026-12-07T15:00:00Z"), "Há 2 dias"],
    [new Date("2026-12-03T15:00:00Z"), "Há 6 dias"],
    [new Date("2026-12-02T15:00:00Z"), "02/12"],
    [new Date("2025-12-28T15:00:00Z"), "28/12/2025"],
  ])("%s → %s", (date, expected) => {
    expect(formatRelative(date, now, SP)).toBe(expected);
  });

  it("treats a time slightly in the future (clock skew) as now", () => {
    expect(formatRelative(new Date(now.getTime() + 30_000), now, SP)).toBe("agora");
  });

  it("decides 'Hoje' and 'Ontem' by the user's day", () => {
    // 10:00 UTC on the 9th is 07:00 today in São Paulo, but 19:00 yesterday in Tokyo,
    // where `now` is already 03:30 on the 10th.
    const morning = new Date("2026-12-09T10:00:00Z");
    expect(formatRelative(morning, now, SP)).toBe("Hoje");
    expect(formatRelative(morning, now, TOKYO)).toBe("Ontem");
  });
});

describe("formatAgoInline (inside sentences)", () => {
  it.each([
    [minutesAgo(0), "agora"],
    [minutesAgo(2), "há 2 min"],
    [hoursAgo(3), "há 3 h"],
    [new Date("2026-12-08T21:05:00Z"), "ontem às 18:05"],
    [new Date("2026-11-28T15:00:00Z"), "em 28/11"],
  ])("%s → %s", (date, expected) => {
    expect(`Sincronizado ${formatAgoInline(date, now, SP)}`).toBe(`Sincronizado ${expected}`);
  });
});

describe("numbers and money", () => {
  it("writes whole reais without cents, as in the design", () => {
    expect(formatBRL(2450)).toBe("R$ 2.450");
    expect(formatBRL(4800)).toBe("R$ 4.800");
  });

  it("keeps cents when there are any", () => {
    expect(formatBRL(2450.5)).toBe("R$ 2.450,50");
    expect(formatBRL(0.99)).toBe("R$ 0,99");
  });

  it("groups thousands with a dot", () => {
    expect(formatNumber(1234)).toBe("1.234");
    expect(formatNumber(142)).toBe("142");
  });
});

describe("initials", () => {
  it.each([
    ["Dana Reyes", "DR"],
    ["Marco Lindqvist", "ML"],
    ["Time de Pessoas", "TP"],
    ["Maria da Silva Santos", "MS"],
    ["Acme Financeiro", "AF"],
    ["Harbor Imóveis", "HI"],
    ["Acme", "AC"],
    ["  ana   ", "AN"],
    ["Reyes, Dana", "RD"],
    ["Ítalo Ávila", "ÍÁ"],
  ])("%s → %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it("falls back to the email, then to ?", () => {
    expect(initials(null, "financeiro@acme.com")).toBe("FI");
    expect(initials("", "no.reply@x.com")).toBe("NO");
    expect(initials(undefined)).toBe("?");
  });
});

describe("formatDateRange (conversation details)", () => {
  const tz = "America/Sao_Paulo";
  const now = new Date("2026-12-10T15:00:00Z");
  const at = (iso: string) => new Date(iso);
  it.each([
    ["one day", "2026-12-09T10:00:00Z", "2026-12-09T20:00:00Z", "9 de dez"],
    ["one month", "2026-12-02T10:00:00Z", "2026-12-09T10:00:00Z", "2 a 9 de dez"],
    ["two months", "2026-11-28T10:00:00Z", "2026-12-09T10:00:00Z", "28 de nov a 9 de dez"],
    [
      "another year",
      "2025-12-28T10:00:00Z",
      "2026-01-03T10:00:00Z",
      "28 de dez de 2025 a 3 de jan de 2026",
    ],
    // 01:00 UTC on the 3rd is still the 2nd in São Paulo.
    ["the user's time zone", "2026-12-03T01:00:00Z", "2026-12-09T10:00:00Z", "2 a 9 de dez"],
  ])("%s", (_label, first, last, expected) => {
    expect(formatDateRange(at(first), at(last), tz, now)).toBe(expected);
  });
});
