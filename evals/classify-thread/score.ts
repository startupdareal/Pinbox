import {
  CATEGORIES,
  type Category,
  type NormalizedAnalysis,
} from "@/server/analysis/thread-analysis";
import type { EvalCase } from "./cases";

// Scoring for the classify-thread eval (task 5.6). Pure: no LLM, no I/O.
//
// The category is the score that matters (it decides where a note goes). Skip reason,
// action kind and due date are checked only where the case states one, and only when
// the category is right: a wrong category already counts as the miss.

export type CaseResult = {
  id: string;
  expected: EvalCase["expected"];
  /** Null when the model gave no usable answer (two invalid answers, or an error). */
  actual:
    | (Pick<NormalizedAnalysis, "category" | "skip_reason" | "action_kind" | "due_date"> &
        Partial<Pick<NormalizedAnalysis, "events">>)
    | null;
  error?: string;
};

export type CaseScore = {
  id: string;
  category: boolean;
  /** Undefined when the case doesn't state it or the category is wrong. */
  skipReason?: boolean;
  actionKind?: boolean;
  dueDate?: boolean;
  /** The same event starts, in any order (classify-thread.v2). */
  events?: boolean;
};

/** "2026-12-10T10:00" from "2026-12-10T10:00:00", so seconds don't count as a miss. */
const startKey = (start: string) => start.trim().slice(0, 16);
const eventKeys = (starts: readonly string[]) => starts.map(startKey).sort().join(" | ");

export function scoreCase(result: CaseResult): CaseScore {
  const { expected, actual } = result;
  const category = actual?.category === expected.category;
  const score: CaseScore = { id: result.id, category };
  if (!category || !actual) return score;
  if (expected.skip_reason) score.skipReason = actual.skip_reason === expected.skip_reason;
  if (expected.action_kind) score.actionKind = actual.action_kind === expected.action_kind;
  if (expected.due_date) score.dueDate = actual.due_date === expected.due_date;
  if (expected.events) {
    score.events =
      eventKeys((actual.events ?? []).map((e) => e.start)) === eventKeys(expected.events);
  }
  return score;
}

export type Ratio = { right: number; total: number };

export type EvalReport = {
  /** Per expected category: how many of its cases got that category (recall). */
  byCategory: Record<Category, Ratio>;
  overall: Ratio;
  skipReason: Ratio;
  actionKind: Ratio;
  dueDate: Ratio;
  events: Ratio;
  /** Cases with any miss, for the printout. */
  misses: { id: string; expected: string; got: string }[];
};

const ratio = (): Ratio => ({ right: 0, total: 0 });
const add = (r: Ratio, ok: boolean | undefined) => {
  if (ok === undefined) return;
  r.total += 1;
  if (ok) r.right += 1;
};

function describe(fields: {
  category: string;
  skip_reason?: string | null;
  action_kind?: string | null;
  due_date?: string | null;
  events?: string[];
}): string {
  const extra = [
    fields.skip_reason,
    fields.action_kind,
    fields.due_date,
    fields.events && `events: ${fields.events.length ? eventKeys(fields.events) : "none"}`,
  ].filter(Boolean);
  return extra.length ? `${fields.category} (${extra.join(", ")})` : fields.category;
}

export function buildReport(results: CaseResult[]): EvalReport {
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, ratio()])) as Record<
    Category,
    Ratio
  >;
  const report: EvalReport = {
    byCategory,
    overall: ratio(),
    skipReason: ratio(),
    actionKind: ratio(),
    dueDate: ratio(),
    events: ratio(),
    misses: [],
  };
  for (const result of results) {
    const score = scoreCase(result);
    add(byCategory[result.expected.category], score.category);
    add(report.overall, score.category);
    add(report.skipReason, score.skipReason);
    add(report.actionKind, score.actionKind);
    add(report.dueDate, score.dueDate);
    add(report.events, score.events);
    const missed = [
      score.category,
      score.skipReason,
      score.actionKind,
      score.dueDate,
      score.events,
    ].includes(false);
    if (missed) {
      report.misses.push({
        id: result.id,
        expected: describe(result.expected),
        got: result.actual
          ? describe({
              ...result.actual,
              events: result.expected.events
                ? (result.actual.events ?? []).map((e) => e.start)
                : undefined,
            })
          : `no answer (${result.error ?? "error"})`,
      });
    }
  }
  return report;
}

const percent = (r: Ratio) =>
  r.total === 0 ? "   –" : `${Math.round((100 * r.right) / r.total)}%`.padStart(4);

/** The table `pnpm eval` prints. */
export function formatReport(report: EvalReport, heading: string): string {
  const row = (label: string, r: Ratio) =>
    `  ${label.padEnd(14)} ${percent(r)}  (${r.right}/${r.total})`;
  const lines = [
    heading,
    "",
    "Category accuracy, by the expected category:",
    ...CATEGORIES.map((c) => row(c, report.byCategory[c])),
    row("all", report.overall),
    "",
    "When the category is right:",
    row("skip reason", report.skipReason),
    row("action kind", report.actionKind),
    row("due date", report.dueDate),
    row("events", report.events),
  ];
  if (report.misses.length) {
    lines.push("", "Misses:");
    for (const miss of report.misses) {
      lines.push(`  ${miss.id}: expected ${miss.expected}, got ${miss.got}`);
    }
  }
  return lines.join("\n");
}
