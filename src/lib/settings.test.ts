import { describe, expect, it } from "vitest";
import { isTimeZone, settingsPatchSchema, touchesSchedule } from "./settings";

const ok = (patch: unknown) => settingsPatchSchema.safeParse(patch).success;

describe("settingsPatchSchema (task 10.1)", () => {
  it("accepts any subset of known fields with allowed values", () => {
    expect(ok({ tiltNotes: false })).toBe(true);
    expect(ok({ showNewsletters: true, showDeadlines: false })).toBe(true);
    expect(ok({ syncFrequency: "TWICE_DAILY", dailySummaryTime: "18:00" })).toBe(true);
    expect(ok({ aiLanguage: "ES", timeZone: "America/Manaus" })).toBe(true);
    for (const days of [30, 15, 7, 3, 1]) expect(ok({ readWindowDays: days })).toBe(true);
    // "Aguardando resposta" (PRD 0005 req. 3).
    expect(ok({ showAwaitingReply: false })).toBe(true);
    for (const days of [2, 3, 5, 7]) expect(ok({ followUpAfterBusinessDays: days })).toBe(true);
  });

  it("refuses an empty change, unknown fields and values outside the options", () => {
    expect(ok({})).toBe(false);
    expect(ok({ userId: "x" })).toBe(false);
    expect(ok({ tiltNotes: false, updatedAt: "now" })).toBe(false);
    expect(ok({ tiltNotes: "no" })).toBe(false);
    expect(ok({ dailySummaryTime: "10:00" })).toBe(false);
    expect(ok({ syncFrequency: "DAILY" })).toBe(false);
    expect(ok({ aiLanguage: "FR" })).toBe(false);
    expect(ok({ timeZone: "Mars/Olympus" })).toBe(false);
    expect(ok({ readWindowDays: 14 })).toBe(false);
    expect(ok({ readWindowDays: "7" })).toBe(false);
    expect(ok({ showAwaitingReply: "on" })).toBe(false);
    expect(ok({ followUpAfterBusinessDays: 4 })).toBe(false);
    expect(ok({ followUpAfterBusinessDays: "3" })).toBe(false);
    expect(ok(null)).toBe(false);
  });
});

describe("isTimeZone", () => {
  it("knows IANA zones and nothing else", () => {
    expect(isTimeZone("America/Sao_Paulo")).toBe(true);
    expect(isTimeZone("UTC")).toBe(true);
    expect(isTimeZone("")).toBe(false);
    expect(isTimeZone("Brasília")).toBe(false);
    expect(isTimeZone("x".repeat(65))).toBe(false);
  });
});

describe("touchesSchedule (task 10.4)", () => {
  it("is true for the frequency, the summary time and the time zone only", () => {
    expect(touchesSchedule({ syncFrequency: "HOURLY" })).toBe(true);
    expect(touchesSchedule({ dailySummaryTime: "07:00" })).toBe(true);
    expect(touchesSchedule({ timeZone: "UTC" })).toBe(true);
    expect(touchesSchedule({ tiltNotes: false, showDeadlines: true })).toBe(false);
  });
});
