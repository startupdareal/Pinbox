import { describe, expect, it } from "vitest";
import {
  DEFAULT_READ_WINDOW_DAYS,
  parseReadWindowParam,
  READ_WINDOW_DAYS,
  readWindowHelp,
  readWindowLongLabel,
  readWindowShortLabel,
  readWindowStart,
} from "./read-window";

describe("reading window (PRD 0002 §4.2)", () => {
  it("offers 30, 15, 7, 3 and 1 days, 7 by default (D28)", () => {
    expect(READ_WINDOW_DAYS).toEqual([30, 15, 7, 3, 1]);
    expect(DEFAULT_READ_WINDOW_DAYS).toBe(7);
  });

  it("labels the options as the PRD writes them", () => {
    expect(READ_WINDOW_DAYS.map(readWindowLongLabel)).toEqual([
      "Últimos 30 dias",
      "Últimos 15 dias",
      "Últimos 7 dias",
      "Últimos 3 dias",
      "Último dia",
    ]);
    expect(READ_WINDOW_DAYS.map(readWindowShortLabel)).toEqual([
      "30 dias",
      "15 dias",
      "7 dias",
      "3 dias",
      "1 dia",
    ]);
    expect(readWindowHelp(7)).toMatch(/Hoje: últimos 7 dias\.$/);
    expect(readWindowHelp(1)).toMatch(/Hoje: último dia\.$/);
  });

  it("reads ?dias= only when it's an allowed value", () => {
    expect(parseReadWindowParam("30")).toBe(30);
    expect(parseReadWindowParam("1")).toBe(1);
    for (const bad of [undefined, "", "14", "07x", "-7", "7.0", "100", ["7", "3"]]) {
      expect(parseReadWindowParam(bad as string | string[] | undefined)).toBeNull();
    }
  });

  it("starts the window N days before now", () => {
    const now = new Date("2026-12-11T15:00:00Z");
    expect(readWindowStart(now, 7).toISOString()).toBe("2026-12-04T15:00:00.000Z");
  });
});
