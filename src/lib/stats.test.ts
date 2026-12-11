import { describe, expect, it } from "vitest";
import {
  countWithShare,
  formatPercent,
  formatSeconds,
  parseStatsPeriod,
  parseStatsTab,
  rejectionWhen,
  statsRange,
  summarizeRejections,
  type RejectionEvent,
  statsUrl,
  weekdayDayMonth,
} from "./stats";

describe("Stats URL state (D52)", () => {
  it("reads the period and the tab, with 7 dias and Visão geral by default", () => {
    expect(parseStatsPeriod(undefined)).toBe("7");
    expect(parseStatsPeriod("30")).toBe("30");
    expect(parseStatsPeriod(["tudo", "7"])).toBe("tudo");
    expect(parseStatsPeriod("90")).toBe("7");
    expect(parseStatsTab("rejeitados")).toBe("rejeitados");
    expect(parseStatsTab("x")).toBe("visao-geral");
  });

  it("keeps the defaults out of the URL", () => {
    expect(statsUrl("7", "visao-geral")).toBe("/stats");
    expect(statsUrl("30", "rejeitados")).toBe("/stats?periodo=30&aba=rejeitados");
    expect(statsUrl("tudo", "visao-geral")).toBe("/stats?periodo=tudo");
  });
});

describe("statsRange (req. 21)", () => {
  it("ends today and counts back 7 or 30 days", () => {
    expect(statsRange("7", "2026-12-11", null)).toEqual({
      from: "2026-12-05",
      to: "2026-12-11",
      bucket: "day",
      days: 7,
    });
    expect(statsRange("30", "2026-12-11", "2026-12-01").from).toBe("2026-11-12");
  });

  it("starts 'Desde o início' on the first sync's day, in weeks", () => {
    expect(statsRange("tudo", "2026-12-11", "2026-11-02")).toEqual({
      from: "2026-11-02",
      to: "2026-12-11",
      bucket: "week",
      days: 40,
    });
    expect(statsRange("tudo", "2026-12-11", null).from).toBe("2026-12-11");
  });
});

describe("formatting", () => {
  it("writes days, shares and seconds in pt-BR", () => {
    expect(weekdayDayMonth("2026-12-03")).toBe("Qui 03/12");
    expect(formatPercent(4, 42)).toBe("9,5%");
    expect(formatPercent(1, 0)).toBe("0,0%");
    expect(countWithShare(3, 52)).toBe("3 (5,8%)");
    expect(formatSeconds(2400)).toBe("2,4 s");
  });
});

describe("summarizeRejections (req. 37–39, D43)", () => {
  const event = (
    category: RejectionEvent["category"],
    reasons: RejectionEvent["reasons"],
    i: number,
  ): RejectionEvent => ({
    id: `e${i}`,
    at: `2026-12-${String(10 - (i % 9)).padStart(2, "0")}T12:00:00Z`,
    category,
    reasons,
    legacy: reasons.length === 0,
    threadId: `t${i}`,
    title: `Post-it ${i}`,
  });
  const groups = [
    { day: "2026-12-09", category: "NEEDS_REPLY" as const, count: 40, charsNotRead: 0 },
    { day: "2026-12-10", category: "NEEDS_REPLY" as const, count: 2, charsNotRead: 0 },
    { day: "2026-12-10", category: "DEADLINE" as const, count: 10, charsNotRead: 0 },
    { day: "2026-12-10", category: "SKIPPED" as const, count: 900, charsNotRead: 0 },
  ];

  it("counts reasons, the matrix, the rates and the old rejections", () => {
    const events = [
      event("NEEDS_REPLY", ["WRONG_CATEGORY", "BAD_SUMMARY"], 1),
      event("NEEDS_REPLY", ["BAD_SUMMARY"], 2),
      event("NEEDS_REPLY", [], 3), // NOT_IMPORTANT, from before v2
      event("NEEDS_REPLY", ["OUT_OF_PERIOD"], 4),
      event("DEADLINE", ["WRONG_CATEGORY"], 5),
    ];
    const result = summarizeRejections(events, groups);
    expect(result.total).toBe(5);
    expect(result.legacy).toBe(1);
    expect(result.postIts).toBe(52);
    expect(result.reasonCounts).toEqual({ WRONG_CATEGORY: 2, BAD_SUMMARY: 2, OUT_OF_PERIOD: 1 });
    expect(result.marks).toBe(5);
    expect(result.matrix.NEEDS_REPLY).toEqual({
      WRONG_CATEGORY: 1,
      BAD_SUMMARY: 2,
      OUT_OF_PERIOD: 1,
    });
    // The old one counts in the rate, but in no reason column.
    expect(result.byCategory.NEEDS_REPLY).toEqual({ rejected: 4, postIts: 42 });
    expect(result.byCategory.DEADLINE).toEqual({ rejected: 1, postIts: 10 });
    expect(result.byCategory.GOOD_TO_KNOW).toEqual({ rejected: 0, postIts: 0 });
  });

  it("keeps the 20 newest", () => {
    const events = Array.from({ length: 25 }, (_, i) => event("DEADLINE", ["BAD_SUMMARY"], i));
    const result = summarizeRejections(events, groups);
    expect(result.recent).toHaveLength(20);
    expect(result.recent[0].id).toBe("e0");
  });
});

describe("rejectionWhen (req. 39)", () => {
  const now = new Date("2026-12-11T18:00:00Z"); // Friday 15:00 in São Paulo
  const tz = "America/Sao_Paulo";
  it("says how long ago in the user's time zone", () => {
    expect(rejectionWhen(new Date("2026-12-11T17:20:00Z"), now, tz)).toBe("Agora há pouco");
    expect(rejectionWhen(new Date("2026-12-11T12:00:00Z"), now, tz)).toBe("Hoje");
    // 01:00 UTC on Dec 11 is still Dec 10 in São Paulo.
    expect(rejectionWhen(new Date("2026-12-11T01:00:00Z"), now, tz)).toBe("Ontem");
    expect(rejectionWhen(new Date("2026-12-07T12:00:00Z"), now, tz)).toBe("Seg 07/12");
  });
});
