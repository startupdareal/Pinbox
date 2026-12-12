import { describe, expect, it } from "vitest";
import {
  computeTimeSaved,
  formatChars,
  formatCompactCount,
  formatSavedTime,
  formatSavedTotal,
  READING_CPM,
  resolvedSnackbar,
  savedMinutes,
  noteTime,
  summarizeTimeSaved,
  TIME_SAVED_SOURCES,
  charsNotRead,
  type TimeSavedNote,
} from "./time-saved";

const TZ = "America/Sao_Paulo";
const note = (
  category: TimeSavedNote["category"],
  createdAt: string,
  threadChars: number,
  cardChars = 0,
): TimeSavedNote => ({ category, createdAt: new Date(createdAt), threadChars, cardChars });

describe("time saved: constants and one note (PRD 0002 req. 31, 33)", () => {
  it("uses the PRD's constants", () => {
    expect(READING_CPM).toBe(1166);
  });

  it("is (thread − card) ÷ 1166 minutes, never negative", () => {
    expect(savedMinutes({ threadChars: 1166 * 3 + 200, cardChars: 200 })).toBe(3);
    expect(savedMinutes({ threadChars: 100, cardChars: 300 })).toBe(0);
    // A failed or pre-v2 note has no conversation length (req. 34, D35).
    expect(savedMinutes({ threadChars: 0, cardChars: 180 })).toBe(0);
  });
});

describe("computeTimeSaved (req. 32–35)", () => {
  const period = { from: "2026-12-05", to: "2026-12-11", timeZone: TZ, bucket: "day" as const };

  it("sums post-its and skipped emails by their characters, per source, inside the period only", () => {
    const notes = [
      note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166 * 2 + 100, 100), // 2 min
      note("DEADLINE", "2026-12-11T12:00:00Z", 1166 + 50, 50), // 1 min
      // Ignorados: the whole conversation, the card isn't subtracted (owner, 2026-12-12).
      note("SKIPPED", "2026-12-09T12:00:00Z", 1166 * 4, 300), // 4 min
      note("SKIPPED", "2026-12-09T13:00:00Z", 0), // before v2: unmeasured (D35)
      note("NEEDS_REPLY", "2026-12-04T12:00:00Z", 99999), // before the period
    ];
    const result = computeTimeSaved(notes, period);
    expect(result.totalMinutes).toBe(7);
    expect(result.bySource).toEqual({
      SKIPPED: 4,
      NEEDS_REPLY: 2,
      NEEDS_ACTION: 0,
      DEADLINE: 1,
      GOOD_TO_KNOW: 0,
    });
    expect(result.postIts).toBe(2);
    expect(result.skipped).toBe(2);
    expect(result.charsNotRead).toBe(1166 * 7);
  });

  it("counts a skipped email's whole conversation and a post-it's conversation minus its card", () => {
    expect(charsNotRead("SKIPPED", { threadChars: 5000, cardChars: 300 })).toBe(5000);
    expect(charsNotRead("NEEDS_ACTION", { threadChars: 5000, cardChars: 300 })).toBe(4700);
    expect(charsNotRead("GOOD_TO_KNOW", { threadChars: 100, cardChars: 300 })).toBe(0);
    expect(charsNotRead("SKIPPED", { threadChars: 0, cardChars: 300 })).toBe(0);
  });

  it("groups by the local day the note was created, with every day of the period", () => {
    // 02:30 UTC on the 11th is still the 10th in São Paulo.
    const result = computeTimeSaved([note("GOOD_TO_KNOW", "2026-12-11T02:30:00Z", 1166)], period);
    expect(result.buckets.map((b) => b.start)).toEqual([
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(result.buckets.find((b) => b.start === "2026-12-10")!.minutes).toBe(1);
    expect(result.buckets.find((b) => b.start === "2026-12-11")!.minutes).toBe(0);
  });

  it("groups by week starting on Monday for 'Desde o início'", () => {
    const result = computeTimeSaved(
      [
        note("NEEDS_ACTION", "2026-11-29T15:00:00Z", 1166), // Sunday → week of Mon 23/11
        note("NEEDS_ACTION", "2026-11-30T15:00:00Z", 1166), // Monday → week of 30/11
        note("NEEDS_ACTION", "2026-12-06T15:00:00Z", 1166), // Sunday → week of 30/11
      ],
      { from: "2026-11-25", to: "2026-12-08", timeZone: TZ, bucket: "week" },
    );
    expect(result.buckets).toEqual([
      { start: "2026-11-23", minutes: 1 },
      { start: "2026-11-30", minutes: 2 },
      { start: "2026-12-07", minutes: 0 },
    ]);
  });

  it("counts rejected notes' time and gives the pie its fixed order", () => {
    // The caller passes rejected notes like any other: their status doesn't matter here.
    const result = computeTimeSaved([note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166)], period);
    expect(Object.keys(result.bySource)).toEqual([...TIME_SAVED_SOURCES]);
    expect(result.totalMinutes).toBe(1);
  });

  it("is all zeros for an empty period", () => {
    const result = computeTimeSaved([], period);
    expect(result).toMatchObject({ totalMinutes: 0, postIts: 0, skipped: 0, charsNotRead: 0 });
    expect(result.buckets).toHaveLength(7);
  });
});

describe("summarizeTimeSaved: grouped rows, as the Stats query gives them", () => {
  it("gives the same answer as the notes one by one", () => {
    const notes = [
      note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 3000, 200),
      note("NEEDS_REPLY", "2026-12-10T16:00:00Z", 100, 300), // negative counts 0
      note("GOOD_TO_KNOW", "2026-12-11T12:00:00Z", 5000, 100),
      note("SKIPPED", "2026-12-09T12:00:00Z", 0),
      note("SKIPPED", "2026-12-09T13:00:00Z", 0),
    ];
    const period = { from: "2026-12-05", to: "2026-12-11", bucket: "day" as const };
    const groups = [
      { day: "2026-12-10", category: "NEEDS_REPLY" as const, count: 2, charsNotRead: 2800 },
      { day: "2026-12-11", category: "GOOD_TO_KNOW" as const, count: 1, charsNotRead: 4900 },
      { day: "2026-12-09", category: "SKIPPED" as const, count: 2, charsNotRead: 0 },
    ];
    expect(summarizeTimeSaved(groups, period)).toEqual(
      computeTimeSaved(notes, { ...period, timeZone: TZ }),
    );
  });
});

describe("formatting", () => {
  it("writes the snackbar's time: seconds under a minute, then minutes and seconds", () => {
    expect(formatSavedTime(0.75)).toBe("45 s");
    expect(formatSavedTime(6 + 1 / 60)).toBe("6 min 1 s");
    expect(formatSavedTime(6)).toBe("6 min");
    expect(formatSavedTime(1 / 60)).toBe("1 s");
    expect(formatSavedTime(0.9999)).toBe("1 min");
  });

  it("writes the Stats total in hours and minutes", () => {
    expect(formatSavedTotal(292)).toBe("4h 52min");
    expect(formatSavedTotal(52.4)).toBe("52 min");
    expect(formatSavedTotal(180)).toBe("3h");
  });

  it("writes large counts as mil and mi", () => {
    expect(formatCompactCount(950)).toBe("950");
    expect(formatCompactCount(231_400)).toBe("231 mil");
    expect(formatCompactCount(46_000)).toBe("46 mil");
    expect(formatCompactCount(1_240_000)).toBe("1,2 mi");
    expect(formatCompactCount(2_000_000)).toBe("2 mi");
    expect(formatChars(7200)).toBe("7.200");
  });
});

describe("resolvedSnackbar (req. 14, D36)", () => {
  it("says the time saved and the characters, in pt-BR", () => {
    expect(resolvedSnackbar({ conversationChars: 7200, savedChars: 7020, cardChars: 180 })).toEqual(
      {
        title: "Resolvido! Você economizou 6 min 1 s com este post-it.",
        detail: "7.200 caracteres da conversa viraram um card de 180. Movido para Resolvidos.",
      },
    );
  });

  it("never says 0 s for a note without a measured conversation", () => {
    expect(resolvedSnackbar({ conversationChars: 0, savedChars: 0, cardChars: 180 })).toEqual({
      title: "Resolvido! Movido para Resolvidos.",
      detail: null,
    });
  });
});

describe("noteTime (PRD 0004 req. 13, D85)", () => {
  it("adds up a note's entries, each with its own card, and skips 'no time data' ones", () => {
    expect(
      noteTime(
        [
          { newChars: 3000, cardChars: 150, noTimeData: false },
          { newChars: 400, cardChars: 170, noTimeData: false },
          { newChars: 100, cardChars: 900, noTimeData: false }, // floored at 0
          { newChars: 0, cardChars: 40, noTimeData: true },
        ],
        170,
      ),
    ).toEqual({ conversationChars: 3500, savedChars: 2850 + 230, cardChars: 170 });
  });

  it("gives the one-line snackbar for a note whose only entry has no time data (D36)", () => {
    const time = noteTime([{ newChars: 0, cardChars: 40, noTimeData: true }], 40);
    expect(resolvedSnackbar(time).detail).toBeNull();
  });

  it("shows the minutes of the entries' sum, not of the whole conversation minus one card", () => {
    const time = noteTime(
      [
        { newChars: READING_CPM * 5, cardChars: READING_CPM, noTimeData: false },
        { newChars: READING_CPM * 2, cardChars: READING_CPM, noTimeData: false },
      ],
      READING_CPM,
    );
    expect(resolvedSnackbar(time).title).toBe("Resolvido! Você economizou 5 min com este post-it.");
  });
});
