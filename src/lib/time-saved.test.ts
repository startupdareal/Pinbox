import { describe, expect, it } from "vitest";
import {
  formatChars,
  formatCompactCount,
  formatSavedTime,
  formatSavedTotal,
  noteTime,
  READING_CPM,
  resolvedSnackbar,
  TIME_SAVED_SOURCES,
} from "./time-saved";

// The ledger's calculation is tested in time-saved-ledger.test.ts.

describe("constants (PRD 0002 req. 25, 31)", () => {
  it("reads 1,166 characters a minute and orders the pie's slices", () => {
    expect(READING_CPM).toBe(1166);
    expect(TIME_SAVED_SOURCES).toEqual([
      "SKIPPED",
      "NEEDS_REPLY",
      "NEEDS_ACTION",
      "DEADLINE",
      "GOOD_TO_KNOW",
    ]);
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
    expect(formatSavedTotal(304)).toBe("5h 04min");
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
