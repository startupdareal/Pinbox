import { describe, expect, it } from "vitest";
import {
  formatChange,
  formatDayMonth,
  formatDays,
  formatMinutes,
  formatPeople,
  formatPercent,
  formatSeconds,
  formatShortMinutes,
  formatTokens,
  formatUpdatedAt,
} from "./admin-format";

describe("admin formatting (pt-BR)", () => {
  it("formats people, percents and changes", () => {
    expect(formatPeople(29)).toBe("29 pessoas");
    expect(formatPeople(1)).toBe("1 pessoa");
    expect(formatPeople(1240)).toBe("1.240 pessoas");
    expect(formatPercent(0.948)).toBe("94,8%");
    expect(formatPercent(0.6)).toBe("60%");
    expect(formatPercent(0.6, 0)).toBe("60%");
    expect(formatPercent(null)).toBe("—");
    expect(formatChange(3)).toBe("+3");
    expect(formatChange(-2)).toBe("−2");
    expect(formatChange(0)).toBe("0");
  });

  it("formats durations, tokens and dates", () => {
    expect(formatMinutes(14)).toBe("14 min");
    expect(formatMinutes(65)).toBe("1h 05min");
    expect(formatMinutes(155.4)).toBe("2h 35min");
    expect(formatMinutes(null)).toBe("—");
    expect(formatShortMinutes(1.8)).toBe("1,8 min");
    expect(formatSeconds(3_200)).toBe("3,2 s");
    expect(formatDays(2.1)).toBe("2,1 dias");
    expect(formatDays(1)).toBe("1,0 dia");
    expect(formatTokens(41_200)).toBe("41 mil");
    expect(formatTokens(300)).toBe("300");
    expect(formatUpdatedAt("2026-12-16T12:40:00Z")).toBe("Atualizado às 09:40");
    expect(formatDayMonth("2026-10-19")).toBe("19/10");
  });
});
