// AI board suggestions (PRD 0008): the rules shared by the server, the panel, Stats and the
// demo. Pure: no database, no Next.js.

import type { FEATURE_LOCKED } from "./features";
import { z } from "zod";
import { cleanGoal, cleanName, goalError, nameError } from "./custom-boards";

/**
 * `CustomBoardPin.promptVersion` of the pins "Criar" makes (req. 19). The user confirmed
 * them with the click, so the build and match jobs never re-score or remove them (D200).
 */
export const SUGGESTION_PIN_VERSION = "suggestion";
/** At most three cards per request (req. 6, D196). */
export const MAX_SUGGESTIONS = 3;
/** Below this many open notes the AI isn't asked (req. 13, D194). */
export const MIN_SUGGESTION_NOTES = 4;
/** The newest open notes sent to the AI (req. 12, D183). */
export const MAX_SUGGESTION_NOTES = 60;
/** A suggestion needs at least this many of the input's notes (req. 14–15). */
export const MIN_NOTES_PER_SUGGESTION = 2;
export const ABOUT_MAX = 90;
export const MAX_NAME_WORDS = 4;
/** A batch with pending cards is shown again for this long (req. 16, D184). */
export const REUSE_MS = 24 * 60 * 60_000;
/** New requests per user per local day (req. 18, D205). */
export const DAILY_SUGGESTION_LIMIT = 10;
/** A dismissed name isn't suggested again for this long (req. 22, D187). */
export const DISMISSED_NAME_DAYS = 30;
/** A pending card shown this long ago expires (req. 24, D188). */
export const SUGGESTION_EXPIRY_DAYS = 7;
/** "Desfazer" works this long after "Criar" (D201): the same window as post-it feedback. */
export const SUGGESTION_UNDO_MS = 10 * 60_000;
/** The panel asks for the result this often, for at most this long (req. 16–17). */
export const SUGGESTION_POLL_MS = 1_500;
export const SUGGESTION_POLL_TIMEOUT_MS = 30_000;

/**
 * The answer the AI must give (req. 14). Loose on purpose: each item is checked on its own
 * afterwards (`checkSuggestions`), so one bad item is dropped instead of failing the call.
 */
export const suggestionsSchema = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            name: z.string().describe(`At most ${MAX_NAME_WORDS} words and 40 characters.`),
            goal: z.string().describe("10–500 characters, written as the user would."),
            about: z
              .string()
              .describe(`At most ${ABOUT_MAX} characters: what the notes share. No final period.`),
            noteIds: z.array(z.string()).describe("At least 2 ids from the input list."),
          })
          .strict(),
      )
      .describe(`At most ${MAX_SUGGESTIONS} suggestions; none when there's no clear theme.`),
  })
  .strict();

export type RawSuggestion = z.infer<typeof suggestionsSchema>["suggestions"][number];

/** A suggestion that passed every check, in the order it's shown. */
export type CheckedSuggestion = {
  position: number;
  name: string;
  goal: string;
  about: string;
  /** The input ids it groups, de-duplicated, in the AI's order. */
  noteIds: string[];
};

/**
 * A board name for comparing (req. 15, D206): accents removed, lowercase, trimmed, inner
 * spaces collapsed. "Renovação  Northwind " and "renovacao northwind" are the same.
 */
export function normalizeBoardName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** "Faturas da Acme e reembolso de R$ 620: 2 post-its" (req. 15). */
export function suggestionReason(about: string, noteCount: number): string {
  return `${about}: ${noteCount} ${noteCount === 1 ? "post-it" : "post-its"}`;
}

/** `about` as stored: one line, without the final period the PRD forbids (D207). */
export function cleanAbout(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/\.+$/, "").trim();
}

/**
 * The server checks (req. 15, D206, D207): drops items with a bad name, goal or reason,
 * fewer than 2 known notes, or a name that matches an existing board, a recently dismissed
 * suggestion or an earlier item. Then sorts by note count, most first (stable), keeps
 * three and numbers them 1–3.
 */
export function checkSuggestions(
  raw: RawSuggestion[],
  {
    inputIds,
    blockedNames,
  }: {
    /** The ids the AI was given. */
    inputIds: ReadonlySet<string>;
    /** Existing board names and names dismissed in the last 30 days. */
    blockedNames: readonly string[];
  },
): CheckedSuggestion[] {
  const blocked = new Set(blockedNames.map(normalizeBoardName));
  const kept: Omit<CheckedSuggestion, "position">[] = [];
  for (const item of raw) {
    const name = cleanName(item.name);
    const goal = cleanGoal(item.goal);
    const about = cleanAbout(item.about);
    if (nameError(name) || name.split(" ").length > MAX_NAME_WORDS) continue;
    if (goalError(goal)) continue;
    if (!about || about.length > ABOUT_MAX) continue;
    const noteIds = [...new Set(item.noteIds.map((id) => id.trim()))].filter((id) =>
      inputIds.has(id),
    );
    if (noteIds.length < MIN_NOTES_PER_SUGGESTION) continue;
    const key = normalizeBoardName(name);
    if (blocked.has(key)) continue;
    blocked.add(key); // the same name twice in one answer: the first one stays
    kept.push({ name, goal, about, noteIds });
  }
  return kept
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.noteIds.length - a.item.noteIds.length || a.index - b.index)
    .slice(0, MAX_SUGGESTIONS)
    .map(({ item }, index) => ({ position: index + 1, ...item }));
}

// ─── What the panel gets back (req. 5–9, 16–21) ─────────────────────────────────────────

/** What a card shows (req. 6). */
export type SuggestionCard = { id: string; name: string; reason: string; position: number };

/** `requestBoardSuggestions` (D202). */
export type SuggestionStart =
  | { state: "ready"; batchId: string; cards: SuggestionCard[] }
  | { state: "queued"; batchId: string }
  | { state: "too_few" }
  | { state: "limit" }
  | { state: "no_llm" }
  /** "Sugestão de quadros" is off for this user (PRD 0010 req. 16, D240). */
  | { state: "locked"; error: typeof FEATURE_LOCKED };

/** `GET /api/board-suggestions?batch=` (req. 16). */
export type SuggestionPoll =
  | { state: "running" }
  | { state: "failed" }
  /** Empty `cards`: the AI found no theme, or every card was answered. */
  | { state: "ready"; cards: SuggestionCard[] };

/** The feature is off (PRD 0010 req. 16): nothing was read or written. */
type Locked = { ok: false; error: typeof FEATURE_LOCKED };
export type AcceptResult =
  { ok: true; boardId: string; name: string } | { ok: false; reason: "not_found" } | Locked;
export type AnswerResult = { ok: true } | { ok: false; reason: "not_found" } | Locked;

/**
 * Everything the panel does, as functions: the app's call the server, the demo's work on
 * the visitor's made-up post-its (D211).
 */
export type SuggestionActions = {
  request: () => Promise<SuggestionStart>;
  poll: (batchId: string) => Promise<SuggestionPoll>;
  /** The cards were rendered (req. 23). Never fails loudly. */
  seen: (ids: string[]) => Promise<void>;
  accept: (id: string) => Promise<AcceptResult>;
  dismiss: (id: string) => Promise<AnswerResult>;
  undo: (id: string) => Promise<AnswerResult>;
};

/** The panel's words (req. 1, 5–9, 19). */
export const suggestionsCopy = {
  button: "Sugerir quadros",
  aiTag: "IA",
  loading: "Procurando temas nos seus post-its…",
  create: "Criar",
  createLabel: (name: string) => `Criar o quadro ${name}`,
  dismiss: "Agora não",
  dismissLabel: (name: string) => `Agora não: dispensar a sugestão ${name}`,
  footer: "Sugestões a partir dos seus post-its. Nada é criado sem você confirmar.",
  empty: "Sem novas sugestões por agora. Tente de novo quando chegarem mais e-mails.",
  tooFew:
    "Ainda há poucos post-its para sugerir quadros. Volte quando seu quadro tiver mais conversas.",
  error: "Não deu para sugerir agora.",
  retry: "Tentar de novo",
  limit: "Você já pediu sugestões muitas vezes hoje. Tente amanhã.",
  created: (name: string) => `Quadro "${name}" criado.`,
  createdDetail: "A IA já separou os post-its dele.",
  undo: "Desfazer",
  undoFailed: "Não foi possível desfazer.",
  answerFailed: "Não deu para responder agora. Tente de novo.",
} as const;

// ─── Stats for nerds (req. 26–31, D189, D190, D214) ─────────────────────────────────────

/** "Ainda em uso": the board was opened in the last 7 days (D190). */
export const IN_USE_DAYS = 7;

export type SuggestionAnswer = "ACCEPTED" | "DISMISSED" | "UNANSWERED";

/**
 * How a shown suggestion counts (req. 27): accepted and not undone; dismissed, undone ones
 * included; pending or expired is "Sem resposta".
 */
export function suggestionAnswer(
  status: "PENDING" | "ACCEPTED" | "DISMISSED" | "EXPIRED",
  undoneAt: Date | string | null,
): SuggestionAnswer {
  if (status === "ACCEPTED") return undoneAt ? "DISMISSED" : "ACCEPTED";
  if (status === "DISMISSED") return "DISMISSED";
  return "UNANSWERED";
}

/** The shown suggestions of the period, by answer, and the accepted boards still in use. */
export type SuggestionCohortCounts = {
  accepted: number;
  dismissed: number;
  unanswered: number;
  /** Accepted, the board still there and opened in the last 7 days. */
  inUse: number;
};

export type RecentSuggestion = {
  id: string;
  /** The local day it was first shown, "2026-12-14". */
  day: string;
  name: string;
  reason: string;
  answer: SuggestionAnswer;
};

export type StatsSuggestions = SuggestionCohortCounts & {
  /** Shown in the period: the three groups add up to it. */
  shown: number;
  answered: number;
  /** accepted ÷ answered, or null with nothing answered. */
  acceptanceRate: number | null;
  /** dismissed ÷ answered, or null with nothing answered. */
  dismissedShare: number | null;
  /** The last 5 shown, newest first, whatever the period (req. 29). */
  recent: RecentSuggestion[];
};

export function summarizeSuggestions(
  counts: SuggestionCohortCounts,
  recent: RecentSuggestion[],
): StatsSuggestions {
  const answered = counts.accepted + counts.dismissed;
  return {
    ...counts,
    shown: answered + counts.unanswered,
    answered,
    acceptanceRate: answered ? counts.accepted / answered : null,
    dismissedShare: answered ? counts.dismissed / answered : null,
    recent,
  };
}

/** Counts a list of shown suggestions, for the demo (the app counts in SQL). */
export function countSuggestions(
  rows: {
    status: "PENDING" | "ACCEPTED" | "DISMISSED" | "EXPIRED";
    undoneAt: Date | string | null;
    /** For "Ainda em uso": the board exists and was opened in the last 7 days. */
    boardInUse: boolean;
  }[],
): SuggestionCohortCounts {
  const counts: SuggestionCohortCounts = { accepted: 0, dismissed: 0, unanswered: 0, inUse: 0 };
  for (const row of rows) {
    const answer = suggestionAnswer(row.status, row.undoneAt);
    if (answer === "ACCEPTED") {
      counts.accepted += 1;
      if (row.boardInUse) counts.inUse += 1;
    } else if (answer === "DISMISSED") counts.dismissed += 1;
    else counts.unanswered += 1;
  }
  return counts;
}
