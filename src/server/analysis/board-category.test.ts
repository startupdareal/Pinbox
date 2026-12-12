import { describe, expect, it } from "vitest";
import type { NoteCategory, SkipReason } from "@/generated/prisma/enums";
import {
  boardCategory,
  statusAfterAnalysis,
  switchedOffCategories,
  switchesFrom,
  type CategorySwitches,
} from "./board-category";

const allOn: CategorySwitches = {
  showNeedsReply: true,
  showNeedsAction: true,
  showDeadlines: true,
  showGoodToKnow: true,
  showNewsletters: false,
};
const llm = (category: NoteCategory, skipReason: SkipReason | null = null) => ({
  category,
  skipReason,
});

describe("boardCategory (D13)", () => {
  it("uses the LLM's category with the default switches", () => {
    for (const c of ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE", "GOOD_TO_KNOW"] as const) {
      expect(boardCategory(llm(c), allOn)).toEqual({ category: c, skipReason: null });
    }
    expect(boardCategory(llm("SKIPPED", "RECEIPT"), allOn)).toEqual({
      category: "SKIPPED",
      skipReason: "RECEIPT",
    });
  });

  it.each([
    ["showNeedsReply", "NEEDS_REPLY"],
    ["showNeedsAction", "NEEDS_ACTION"],
    ["showDeadlines", "DEADLINE"],
    ["showGoodToKnow", "GOOD_TO_KNOW"],
  ] as const)("%s off moves %s to Skipped as Other", (sw, category) => {
    expect(boardCategory(llm(category), { ...allOn, [sw]: false })).toEqual({
      category: "SKIPPED",
      skipReason: "OTHER",
    });
  });

  it("'Newsletters e promoções' brings newsletters and promotions as Good to know", () => {
    const on = { ...allOn, showNewsletters: true };
    expect(boardCategory(llm("SKIPPED", "NEWSLETTER"), on).category).toBe("GOOD_TO_KNOW");
    expect(boardCategory(llm("SKIPPED", "PROMOTION"), on).category).toBe("GOOD_TO_KNOW");
    expect(boardCategory(llm("SKIPPED", "RECEIPT"), on).category).toBe("SKIPPED");
    // …unless Good to know itself is off.
    expect(boardCategory(llm("SKIPPED", "NEWSLETTER"), { ...on, showGoodToKnow: false })).toEqual({
      category: "SKIPPED",
      skipReason: "OTHER",
    });
  });

  it("'Não é importante' keeps a note in Skipped", () => {
    expect(boardCategory(llm("NEEDS_REPLY"), allOn, "NOT_IMPORTANT")).toEqual({
      category: "SKIPPED",
      skipReason: "OTHER",
    });
  });

  it("'Deveria estar no quadro' keeps it on the board, even with its switch off", () => {
    expect(boardCategory(llm("SKIPPED", "NOTIFICATION"), allOn, "SHOULD_BE_ON_BOARD")).toEqual({
      category: "GOOD_TO_KNOW",
      skipReason: null,
    });
    expect(
      boardCategory(llm("DEADLINE"), { ...allOn, showDeadlines: false }, "SHOULD_BE_ON_BOARD"),
    ).toEqual({ category: "DEADLINE", skipReason: null });
  });
});

describe("statusAfterAnalysis", () => {
  const done = { status: "DONE" as const, statusChangedAt: new Date("2026-12-05T12:00:00Z") };

  it("a new note, or an open one, is open", () => {
    expect(statusAfterAnalysis(null, null)).toEqual({ status: "OPEN", reopened: false });
    expect(statusAfterAnalysis({ status: "OPEN", statusChangedAt: null }, new Date())).toEqual({
      status: "OPEN",
      reopened: false,
    });
  });

  it("a finished or expired note reopens only when someone wrote after that", () => {
    expect(statusAfterAnalysis(done, new Date("2026-12-06T09:00:00Z"))).toEqual({
      status: "OPEN",
      reopened: true,
    });
    expect(statusAfterAnalysis(done, new Date("2026-12-04T09:00:00Z"))).toEqual({
      status: "DONE",
      reopened: false,
    });
    expect(statusAfterAnalysis({ ...done, status: "EXPIRED" }, null)).toEqual({
      status: "EXPIRED",
      reopened: false,
    });
  });

  it("a rejected note stays rejected, even after a new message (D41)", () => {
    expect(
      statusAfterAnalysis({ ...done, status: "REJECTED" }, new Date("2026-12-06T09:00:00Z")),
    ).toEqual({ status: "REJECTED", reopened: false });
  });
});

describe("switchedOffCategories", () => {
  it("lists the board categories whose switch is off; newsletters have no filter", () => {
    expect(switchedOffCategories(allOn)).toEqual([]);
    expect(
      switchedOffCategories({ ...allOn, showGoodToKnow: false, showDeadlines: false }),
    ).toEqual(["DEADLINE", "GOOD_TO_KNOW"]);
    expect(switchedOffCategories({ ...allOn, showNewsletters: true })).toEqual([]);
  });
});

describe("switchesFrom", () => {
  it("uses the schema defaults when there is no Settings row", () => {
    expect(switchesFrom(null)).toEqual({
      showNeedsReply: true,
      showNeedsAction: true,
      showDeadlines: true,
      showGoodToKnow: true,
      showNewsletters: false,
    });
    expect(switchesFrom({ showDeadlines: false }).showDeadlines).toBe(false);
  });
});
