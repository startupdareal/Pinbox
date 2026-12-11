import { describe, expect, it } from "vitest";
import {
  countWithShare,
  formatPercent,
  formatSeconds,
  parseStatsPeriod,
  parseStatsTab,
  statsRange,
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
