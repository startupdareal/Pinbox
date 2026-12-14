import { normalizeBoardName, type CheckedSuggestion } from "@/lib/board-suggestions";
import type { BoardEvalCase, ExpectedTheme } from "./cases";

// Scoring for the board-suggest eval (D217). Pure: no LLM, no I/O.
//
// The model's answer goes through the server's own checks first (`checkSuggestions`), so
// the score is about what a user would see. A theme is found when one kept suggestion
// holds at least half of its notes, and at least 2.

export type BoardCaseResult = {
  id: string;
  /** Null when the model gave no usable answer (two invalid answers, or an error). */
  kept: CheckedSuggestion[] | null;
  /** How many items the model proposed, before the checks. */
  proposed: number;
  /** Note ids in the answer that weren't in the input. */
  unknownIds: number;
  error?: string;
};

export type BoardCaseScore = {
  id: string;
  pass: boolean;
  found: string[];
  missed: string[];
  /** Kept suggestions that match no expected theme. */
  extra: string[];
  /** Kept suggestions that group blocked notes or use a forbidden name. */
  broken: string[];
};

const overlap = (suggestion: CheckedSuggestion, theme: ExpectedTheme) =>
  suggestion.noteIds.filter((id) => theme.refs.includes(id)).length;

const finds = (suggestion: CheckedSuggestion, theme: ExpectedTheme) => {
  const shared = overlap(suggestion, theme);
  return shared >= 2 && shared * 2 >= theme.refs.length;
};

export function scoreBoardCase(c: BoardEvalCase, result: BoardCaseResult): BoardCaseScore {
  const kept = result.kept ?? [];
  const found = c.themes.filter((t) => kept.some((s) => finds(s, t))).map((t) => t.name);
  const missed = c.themes.filter((t) => !found.includes(t.name)).map((t) => t.name);
  const extra = kept.filter((s) => !c.themes.some((t) => finds(s, t))).map((s) => s.name);
  const forbidden = new Set((c.forbiddenNames ?? []).map(normalizeBoardName));
  const blocked = c.blocked ?? [];
  const broken = kept
    .filter(
      (s) =>
        forbidden.has(normalizeBoardName(s.name)) ||
        s.noteIds.filter((id) => blocked.includes(id)).length >= 2,
    )
    .map((s) => s.name);
  // No theme expected: any suggestion is a miss. Otherwise extras are allowed (the model
  // may see a theme we didn't label), but nothing broken.
  const pass =
    result.kept !== null &&
    missed.length === 0 &&
    broken.length === 0 &&
    (c.themes.length > 0 || kept.length === 0);
  return { id: c.id, pass, found, missed, extra, broken };
}

export type BoardEvalReport = {
  scores: BoardCaseScore[];
  passed: number;
  themes: { found: number; total: number };
  proposed: number;
  kept: number;
  unknownIds: number;
  errors: { id: string; error: string }[];
};

export function buildBoardReport(
  selected: BoardEvalCase[],
  results: BoardCaseResult[],
): BoardEvalReport {
  const scores = results.map((r) =>
    scoreBoardCase(
      selected.find((c) => c.id === r.id)!,
      r,
    ),
  );
  return {
    scores,
    passed: scores.filter((s) => s.pass).length,
    themes: {
      found: scores.reduce((n, s) => n + s.found.length, 0),
      total: scores.reduce((n, s) => n + s.found.length + s.missed.length, 0),
    },
    proposed: results.reduce((n, r) => n + r.proposed, 0),
    kept: results.reduce((n, r) => n + (r.kept?.length ?? 0), 0),
    unknownIds: results.reduce((n, r) => n + r.unknownIds, 0),
    errors: results.flatMap((r) => (r.error ? [{ id: r.id, error: r.error }] : [])),
  };
}

/** The table `pnpm eval:boards` prints. */
export function formatBoardReport(report: BoardEvalReport, heading: string): string {
  const lines = [
    heading,
    "",
    `Cases passed: ${report.passed}/${report.scores.length}`,
    `Themes found: ${report.themes.found}/${report.themes.total}`,
    `Suggestions kept after the checks: ${report.kept}/${report.proposed}`,
    `Note ids not in the input: ${report.unknownIds}`,
    "",
  ];
  for (const s of report.scores) {
    const parts = [
      s.found.length ? `found ${s.found.join(", ")}` : "",
      s.missed.length ? `missed ${s.missed.join(", ")}` : "",
      s.extra.length ? `extra ${s.extra.join(", ")}` : "",
      s.broken.length ? `BROKEN ${s.broken.join(", ")}` : "",
    ].filter(Boolean);
    const error = report.errors.find((e) => e.id === s.id);
    lines.push(
      `  ${s.pass ? "pass" : "FAIL"}  ${s.id}: ${error ? `no answer (${error.error})` : parts.join("; ") || "no suggestion"}`,
    );
  }
  return lines.join("\n");
}
