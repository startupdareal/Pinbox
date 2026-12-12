import { describe, expect, it } from "vitest";
import {
  formatSavedTotal,
  groupLedger,
  PAGE_CHARS,
  READING_CPM,
  summarizeLedger,
  TRIAGE_SECONDS,
  type LedgerEntry,
  type TimeSavedPeriod,
} from "./time-saved";

// PRD 0004 §4.1 (req. 3–8, 11–12, 22–24), D75–D76, D81. Tech. §7's list of cases.

const WEEK: TimeSavedPeriod = { from: "2026-12-06", to: "2026-12-12", bucket: "day" };

const entry = (change: Partial<LedgerEntry> = {}): LedgerEntry => ({
  day: "2026-12-10",
  category: "NEEDS_REPLY",
  rejected: false,
  newChars: READING_CPM * 10, // 10 min of reading
  cardChars: READING_CPM, // 1 min of card
  noTimeData: false,
  ...change,
});

const summary = (entries: LedgerEntry[], period = WEEK) =>
  summarizeLedger(groupLedger(entries), period);

describe("summarizeLedger: the rules", () => {
  it("uses the PRD's constants", () => {
    expect([READING_CPM, TRIAGE_SECONDS, PAGE_CHARS]).toEqual([1166, 6, 2000]);
  });

  it("leitura evitada = (novas − card) ÷ 1166 per valid post-it; triage 6 s per ignored entry", () => {
    const s = summary([
      entry(),
      entry({ category: "SKIPPED", newChars: 99_999, cardChars: 0 }),
      entry({ category: "SKIPPED", newChars: 50, cardChars: 0 }),
    ]);
    expect(s.avoided).toBeCloseTo(9);
    expect(s.triage).toBeCloseTo((2 * 6) / 60);
    expect(s.total).toBeCloseTo(s.avoided + s.triage);
    expect(s.ignored).toBe(2);
    expect(s.emails).toBe(3);
  });

  it("floors each entry at zero: a card longer than its new messages adds nothing", () => {
    const s = summary([entry({ newChars: 100, cardChars: 400 }), entry()]);
    expect(s.avoided).toBeCloseTo(9); // not 9 − 300/1166
    expect(s.pages).toBe(Math.round((READING_CPM * 9) / PAGE_CHARS));
  });

  it("counts new messages only: a thread's entries add up, each message once", () => {
    // First analysis: 3 messages; a reply later: 1 new message, the card grew.
    const s = summary([
      entry({ day: "2026-12-09", newChars: 3000, cardChars: 150 }),
      entry({ day: "2026-12-11", newChars: 400, cardChars: 170 }),
    ]);
    expect(s.avoided).toBeCloseTo((2850 + 230) / READING_CPM);
    expect(s.without).toBeCloseTo(3400 / READING_CPM);
    expect(s.with).toBeCloseTo(320 / READING_CPM);
  });

  it("leaves rejected post-its out of Time, and brings them back when undone (req. 11)", () => {
    const rejected = summary([entry(), entry({ rejected: true })]);
    const undone = summary([entry(), entry({ rejected: false })]);
    expect(rejected.avoided).toBeCloseTo(9);
    expect(undone.avoided).toBeCloseTo(18);
    // Still an email Pinbox read ("de N lidos").
    expect(rejected.emails).toBe(2);
  });

  it("counts a rescued email as a post-it, not as triage (req. 12)", () => {
    // "Deveria estar no quadro": the note's current category is no longer SKIPPED.
    const s = summary([entry({ category: "GOOD_TO_KNOW" })]);
    expect(s.triage).toBe(0);
    expect(s.ignored).toBe(0);
    expect(s.bySource.GOOD_TO_KNOW).toBeCloseTo(9);
  });

  it("counts a type switched off in Settings as triage (req. 3, D75)", () => {
    // D13 moved a Para saber note to Skipped: its current category is SKIPPED.
    const s = summary([entry({ category: "SKIPPED" })]);
    expect(s.avoided).toBe(0);
    expect(s.triage).toBeCloseTo(0.1);
    expect(s.bySource.GOOD_TO_KNOW).toBe(0);
  });

  it("leaves 'no time data' entries out of Time and counts them apart (req. 22)", () => {
    const s = summary([entry(), entry({ newChars: 0, cardChars: 40, noTimeData: true })]);
    expect(s.avoided).toBeCloseTo(9);
    expect(s.with).toBeCloseTo(1); // the flagged card isn't "read with Pinbox"
    expect(s.noTimeData).toBe(1);
    expect(s.emails).toBe(2);
  });

  it("com e sem Pinbox: sem = novas + triagem, com = cards, redução = 1 − com ÷ sem", () => {
    const s = summary([entry(), entry({ category: "SKIPPED" })]);
    expect(s.without).toBeCloseTo(10 + 0.1);
    expect(s.with).toBeCloseTo(1);
    expect(s.reduction).toBeCloseTo(1 - 1 / 10.1);
  });

  it("gives no reduction when 'sem' is under a minute (req. 22: '—')", () => {
    const s = summary([entry({ newChars: 600, cardChars: 100 })]);
    expect(s.without).toBeLessThan(1);
    expect(s.reduction).toBeNull();
    expect(summary([]).reduction).toBeNull();
  });

  it("is all zeros for an empty period, with every day as a bar of height 0", () => {
    const s = summary([]);
    expect([s.avoided, s.triage, s.total, s.pages, s.ignored, s.emails]).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
    expect(s.buckets).toHaveLength(7);
    expect(s.buckets.every((b) => b.minutes === 0)).toBe(true);
  });

  it("only counts entries whose day is inside the period (req. 9)", () => {
    const s = summary([entry({ day: "2026-12-05" }), entry({ day: "2026-12-13" }), entry()]);
    expect(s.emails).toBe(1);
  });
});

describe("summarizeLedger: chart and pie (req. 23–24)", () => {
  const mixed = [
    entry({ day: "2026-12-06" }),
    entry({ day: "2026-12-08", category: "DEADLINE", newChars: 5000, cardChars: 200 }),
    entry({ day: "2026-12-08", category: "SKIPPED" }),
    entry({ day: "2026-12-11", category: "NEEDS_ACTION", rejected: true }),
    entry({ day: "2026-12-12", category: "GOOD_TO_KNOW", newChars: 90, cardChars: 300 }),
    ...Array.from({ length: 40 }, () => entry({ day: "2026-12-09", category: "SKIPPED" })),
  ];

  it("the daily bars add up to Tempo de volta", () => {
    const s = summary(mixed);
    const bars = s.buckets.reduce((sum, b) => sum + b.minutes, 0);
    expect(bars).toBeCloseTo(s.total, 10);
    expect(s.buckets.map((b) => b.start)).toEqual([
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
    expect(s.buckets[1].minutes).toBe(0); // no 1% minimum here
  });

  it("the weekly bars ('Desde o início') add up too, weeks starting on Monday", () => {
    const s = summary(mixed, { from: "2026-12-06", to: "2026-12-12", bucket: "week" });
    expect(s.buckets.map((b) => b.start)).toEqual(["2026-11-30", "2026-12-07"]);
    expect(s.buckets.reduce((sum, b) => sum + b.minutes, 0)).toBeCloseTo(s.total, 10);
  });

  it("the pie's slices are triage and avoided reading by category, and add up to the total", () => {
    const s = summary(mixed);
    const slices = Object.values(s.bySource).reduce((sum, m) => sum + m, 0);
    expect(slices).toBeCloseTo(s.total, 10);
    expect(s.bySource.SKIPPED).toBeCloseTo(s.triage);
    expect(s.bySource.NEEDS_ACTION).toBe(0); // rejected
  });

  it("the design's sample: 942 ignored emails are 1h 34min of triage", () => {
    const s = summary(Array.from({ length: 942 }, () => entry({ category: "SKIPPED" })));
    expect(formatSavedTotal(s.triage)).toBe("1h 34min");
  });
});

describe("groupLedger", () => {
  it("adds entries up by day, current category and rejected, as the SQL does", () => {
    const groups = groupLedger([
      entry(),
      entry({ newChars: 100, cardChars: 400 }),
      entry({ noTimeData: true, newChars: 0, cardChars: 50 }),
      entry({ rejected: true }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toEqual({
      day: "2026-12-10",
      category: "NEEDS_REPLY",
      rejected: false,
      entries: 3,
      noTimeData: 1,
      newChars: READING_CPM * 10 + 100,
      cardChars: READING_CPM + 400,
      avoidedChars: READING_CPM * 9,
    });
  });
});
