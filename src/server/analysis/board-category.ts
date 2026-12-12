import type {
  NoteCategory,
  NoteOverride,
  NoteStatus,
  Settings,
  SkipReason,
} from "@/generated/prisma/client";
import type { BoardCategory } from "@/lib/copy";

// Where a note goes on the board, from the LLM's choice, the Settings switches (PRD req.
// 52, D13) and the user's feedback (req. 30–31). Pure: used when a note is written (5.3)
// and again for every note when a switch changes (10.3).

export type CategorySwitches = Pick<
  Settings,
  "showNeedsReply" | "showNeedsAction" | "showDeadlines" | "showGoodToKnow" | "showNewsletters"
>;

/** The switches from a Settings row, with the schema's defaults when there is none. */
export function switchesFrom(
  settings: Partial<CategorySwitches> | null | undefined,
): CategorySwitches {
  return {
    showNeedsReply: settings?.showNeedsReply ?? true,
    showNeedsAction: settings?.showNeedsAction ?? true,
    showDeadlines: settings?.showDeadlines ?? true,
    showGoodToKnow: settings?.showGoodToKnow ?? true,
    showNewsletters: settings?.showNewsletters ?? false,
  };
}

/** Settings fields that change where notes go. */
export const CATEGORY_SWITCH_KEYS = [
  "showNeedsReply",
  "showNeedsAction",
  "showDeadlines",
  "showGoodToKnow",
  "showNewsletters",
] as const satisfies readonly (keyof CategorySwitches)[];

const SWITCH: Record<BoardCategory, keyof CategorySwitches> = {
  NEEDS_REPLY: "showNeedsReply",
  NEEDS_ACTION: "showNeedsAction",
  DEADLINE: "showDeadlines",
  GOOD_TO_KNOW: "showGoodToKnow",
};

/**
 * The board's categories whose Settings switch is off: their notes go to Skipped, and
 * the board hides their filter button.
 */
export function switchedOffCategories(switches: CategorySwitches): BoardCategory[] {
  return (Object.keys(SWITCH) as BoardCategory[]).filter((category) => !switches[SWITCH[category]]);
}

/** Skip reasons that "Newsletters e promoções" brings onto the board as Good to know. */
const NEWSLETTER_REASONS: ReadonlySet<SkipReason> = new Set(["NEWSLETTER", "PROMOTION"]);

export type Placement = { category: NoteCategory; skipReason: SkipReason | null };

export function boardCategory(
  llm: { category: NoteCategory; skipReason: SkipReason | null },
  switches: CategorySwitches,
  override: NoteOverride = "NONE",
): Placement {
  // "Não é importante": stays in Skipped whatever the LLM says later.
  if (override === "NOT_IMPORTANT") {
    return { category: "SKIPPED", skipReason: llm.skipReason ?? "OTHER" };
  }

  let category = llm.category;
  if (
    category === "SKIPPED" &&
    switches.showNewsletters &&
    llm.skipReason &&
    NEWSLETTER_REASONS.has(llm.skipReason)
  ) {
    category = "GOOD_TO_KNOW";
  }

  // "Deveria estar no quadro": on the board, in the LLM's category when it had one.
  if (override === "SHOULD_BE_ON_BOARD") {
    return { category: category === "SKIPPED" ? "GOOD_TO_KNOW" : category, skipReason: null };
  }

  if (category === "SKIPPED") return { category, skipReason: llm.skipReason ?? "OTHER" };
  // PRD 0005 req. 34: switching "Aguardando resposta" off hides these post-its; it never
  // sends them to Skipped.
  if (category === "AWAITING_REPLY") return { category, skipReason: null };
  // D13: a category switched off goes to Skipped with the reason "Other".
  if (!switches[SWITCH[category]]) return { category: "SKIPPED", skipReason: "OTHER" };
  return { category, skipReason: null };
}

/**
 * A note's status after the thread is analyzed again. A note the user finished
 * ("Concluído") or that left the board on its own comes back only when someone wrote
 * after that; otherwise it stays where it was. The lifecycle (4.6) runs after each sync
 * and expires it again if its rule still applies. A note the user rejected stays rejected,
 * whatever arrives later (D41).
 */
export function statusAfterAnalysis(
  current: { status: NoteStatus; statusChangedAt: Date | null } | null,
  lastInboundAt: Date | null,
): { status: NoteStatus; reopened: boolean } {
  if (!current || current.status === "OPEN") return { status: "OPEN", reopened: false };
  if (current.status === "REJECTED") return { status: "REJECTED", reopened: false };
  const changed = current.statusChangedAt;
  if (changed && lastInboundAt && lastInboundAt.getTime() > changed.getTime()) {
    return { status: "OPEN", reopened: true };
  }
  return { status: current.status, reopened: false };
}
