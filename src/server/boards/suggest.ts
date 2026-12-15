// "Sugerir quadros" (PRD 0008 §4.3): the AI proposes up to three custom boards from the
// user's open post-its. `startSuggestions` answers the panel's request (reuse, limits,
// enqueue), the `suggest-boards` job runs `runSuggestBoards`, and the panel polls
// `readSuggestionBatch`.
//
// Only stored note fields go to the AI: category, title, summary, and the names and
// companies of the people on the thread. Never email text, never email addresses (D183,
// D203). The suggestions keep their name, goal and reason; nothing else is stored.

import { randomUUID } from "node:crypto";
import type { PgBoss } from "pg-boss";
import type { NoteCategory, PrismaClient } from "@/generated/prisma/client";
import {
  checkSuggestions,
  DAILY_SUGGESTION_LIMIT,
  DISMISSED_NAME_DAYS,
  MAX_SUGGESTION_NOTES,
  MIN_SUGGESTION_NOTES,
  REUSE_MS,
  SUGGESTION_EXPIRY_DAYS,
  suggestionReason,
  suggestionsSchema,
  type SuggestionCard,
  type SuggestionPoll,
  type SuggestionStart,
} from "@/lib/board-suggestions";
import { localDay } from "@/lib/local-day";
import { isReadWindowDays, readWindowStart, DEFAULT_READ_WINDOW_DAYS } from "@/lib/read-window";
import { zonedToUtc } from "@/lib/zoned-time";
import { AI_LANGUAGE_NAMES } from "../analysis/classify-prompt";
import { FEATURE_LOCKED } from "@/lib/features";
import { featuresFor } from "../account/features";
import { getDb } from "../db";
import { jobs } from "../jobs/definitions";
import { enqueue, getBoss } from "../jobs/queue";
import { generateForUser } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { loadPrompt, renderPrompt } from "../prompts/loader";
import { windowFilter } from "../queries/board-window";

const MAX_OUTPUT_TOKENS = 1_500;
/** People listed per note: enough to see a theme, not the whole CC line. */
const MAX_PEOPLE_PER_NOTE = 5;
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

type Db = Pick<
  PrismaClient,
  | "settings"
  | "note"
  | "customBoard"
  | "boardSuggestion"
  | "llmConnection"
  | "userFeature"
  | "$transaction"
>;

// ─── The input (req. 12, D203) ──────────────────────────────────────────────────────────

/** How the prompt names each category: plain words, the post-it's kind. */
const CATEGORY_WORDS: Record<NoteCategory, string> = {
  NEEDS_REPLY: "needs a reply",
  NEEDS_ACTION: "needs an action",
  DEADLINE: "deadline",
  GOOD_TO_KNOW: "good to know",
  SKIPPED: "skipped",
  AWAITING_REPLY: "waiting for their reply",
};

export type SuggestionNote = {
  /** The short id the AI sees ("n1"…), mapped back to the thread. */
  ref: string;
  threadId: string;
  category: NoteCategory;
  title: string;
  summary: string;
  people: string[];
};

/**
 * The user's open post-its on the main board, inside the saved read window, newest first,
 * at most 60. The same filter as the board (`windowFilter`), with the saved window and not
 * the board's `?dias=` (D203).
 */
export async function suggestionNotes(
  db: Pick<PrismaClient, "settings" | "note">,
  userId: string,
  now: Date,
): Promise<SuggestionNote[]> {
  const settings = await db.settings.findUnique({
    where: { userId },
    select: { readWindowDays: true, showAwaitingReply: true },
  });
  const days = isReadWindowDays(settings?.readWindowDays)
    ? settings.readWindowDays
    : DEFAULT_READ_WINDOW_DAYS;
  const notes = await db.note.findMany({
    where: {
      userId,
      status: "OPEN",
      ...windowFilter(readWindowStart(now, days), settings?.showAwaitingReply ?? true),
    },
    orderBy: [{ sortAt: "desc" }, { id: "desc" }],
    take: MAX_SUGGESTION_NOTES,
    select: {
      threadId: true,
      category: true,
      title: true,
      summary: true,
      thread: {
        select: {
          contacts: {
            orderBy: { lastSeenAt: "desc" },
            take: MAX_PEOPLE_PER_NOTE,
            select: { contact: { select: { name: true, company: true } } },
          },
        },
      },
    },
  });
  return notes.map((note, index) => ({
    ref: `n${index + 1}`,
    threadId: note.threadId,
    category: note.category,
    title: note.title,
    summary: note.summary,
    people: note.thread.contacts.flatMap(({ contact }) => {
      const label = [contact.name, contact.company].filter(Boolean).join(", ");
      return label ? [label] : [];
    }),
  }));
}

/** Names the AI must not suggest: existing boards and names dismissed in 30 days (req. 12, 15). */
async function blockedBoards(
  db: Pick<PrismaClient, "customBoard" | "boardSuggestion">,
  userId: string,
  now: Date,
) {
  const since = new Date(now.getTime() - DISMISSED_NAME_DAYS * 24 * 60 * 60_000);
  const [boards, dismissed] = await Promise.all([
    db.customBoard.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { name: true, goal: true },
    }),
    db.boardSuggestion.findMany({
      where: { userId, status: "DISMISSED", answeredAt: { gte: since } },
      orderBy: { answeredAt: "desc" },
      select: { name: true },
    }),
  ]);
  return { boards, dismissed: [...new Set(dismissed.map((s) => s.name))] };
}

const jsonLines = (rows: object[]) =>
  rows.length ? rows.map((row) => JSON.stringify(row)).join("\n") : "(none)";

/** The prompt's variables. Exported for the evals, which build the same input. */
export function suggestionPromptValues(input: {
  language: string;
  notes: Pick<SuggestionNote, "ref" | "category" | "title" | "summary" | "people">[];
  boards: { name: string; goal: string }[];
  dismissed: string[];
}) {
  return {
    language: input.language,
    notes: jsonLines(
      input.notes.map((note) => ({
        id: note.ref,
        category: CATEGORY_WORDS[note.category],
        title: note.title,
        summary: note.summary,
        people: note.people,
      })),
    ),
    boards: jsonLines(input.boards.map(({ name, goal }) => ({ name, goal }))),
    dismissed: input.dismissed.length ? input.dismissed.join("\n") : "(none)",
  };
}

// ─── The job (req. 14–16) ───────────────────────────────────────────────────────────────

export type SuggestBoardsDeps = {
  db: Db;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): SuggestBoardsDeps {
  return {
    db: getDb(),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ job: "suggest-boards" }),
  };
}

export type SuggestBoardsResult =
  | { status: "saved"; count: number }
  /** The AI found no theme, or every item failed the checks. */
  | { status: "none" }
  /** Fewer than 4 open notes by the time the job ran (D194). */
  | { status: "too_few" }
  /** The feature was turned off after the request (PRD 0010 req. 16): no AI call. */
  | { status: typeof FEATURE_LOCKED };

/**
 * Asks the AI, checks the answer and saves the batch. The user's pending suggestions from
 * older batches expire in the same transaction (D208). Throws when there is no working AI
 * connection or the AI fails: the job fails and the panel shows the error state (req. 17).
 * Logs counts only.
 */
export async function runSuggestBoards(
  userId: string,
  batchId: string,
  deps: SuggestBoardsDeps = defaultDeps(),
): Promise<SuggestBoardsResult> {
  const log = deps.log.child({ userId, batchId });
  if (!(await featuresFor(deps.db, userId)).boardSuggestions) {
    log.info("board suggestions skipped: feature off");
    return { status: FEATURE_LOCKED };
  }
  const now = deps.now();
  const notes = await suggestionNotes(deps.db, userId, now);
  if (notes.length < MIN_SUGGESTION_NOTES) {
    log.info("board suggestions skipped: too few notes", { notes: notes.length });
    return { status: "too_few" };
  }
  const settings = await deps.db.settings.findUnique({
    where: { userId },
    select: { aiLanguage: true },
  });
  const { boards, dismissed } = await blockedBoards(deps.db, userId, now);
  const prompt = renderPrompt(
    loadPrompt("board-suggest"),
    suggestionPromptValues({
      language: AI_LANGUAGE_NAMES[settings?.aiLanguage ?? "PT_BR"],
      notes,
      boards,
      dismissed,
    }),
  );
  const result = await deps.generate(userId, {
    schema: suggestionsSchema,
    schemaName: "board_suggestions",
    system: prompt.system,
    prompt: prompt.prompt,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    purpose: "BOARD_SUGGEST",
  });

  const threadOf = new Map(notes.map((note) => [note.ref, note.threadId]));
  const checked = checkSuggestions(result.data.suggestions, {
    inputIds: new Set(threadOf.keys()),
    blockedNames: [...boards.map((b) => b.name), ...dismissed],
  });
  log.info("board suggestions made", {
    notes: notes.length,
    proposed: result.data.suggestions.length,
    kept: checked.length,
  });
  if (checked.length === 0) return { status: "none" };

  await deps.db.$transaction([
    deps.db.boardSuggestion.updateMany({
      where: { userId, status: "PENDING", batchId: { not: batchId } },
      data: { status: "EXPIRED" },
    }),
    ...checked.map((suggestion) =>
      deps.db.boardSuggestion.create({
        data: {
          userId,
          batchId,
          position: suggestion.position,
          name: suggestion.name,
          goal: suggestion.goal,
          about: suggestion.about,
          noteCount: suggestion.noteIds.length,
          promptVersion: prompt.id,
          createdAt: now,
          notes: {
            create: suggestion.noteIds.map((ref) => ({ threadId: threadOf.get(ref)! })),
          },
        },
      }),
    ),
  ]);
  return { status: "saved", count: checked.length };
}

// ─── The request and the polling (req. 16–18, D202, D204, D205) ─────────────────────────

export type { SuggestionCard, SuggestionPoll, SuggestionStart };

type Boss = Pick<PgBoss, "findJobs" | "send">;

export type StartSuggestionsDeps = {
  db: Db;
  boss: () => Promise<Boss>;
  now: () => Date;
  newId: () => string;
};

function defaultStartDeps(): StartSuggestionsDeps {
  return { db: getDb(), boss: getBoss, now: () => new Date(), newId: randomUUID };
}

/** Read when called, not at import: no load-order dependency on the job definitions. */
const queue = () => jobs.suggestBoards.name;
const LIVE_STATES = new Set(["created", "retry", "active"]);

/** The batch's cards still waiting for an answer, in order. */
async function pendingCards(
  db: Pick<PrismaClient, "boardSuggestion">,
  userId: string,
  batchId: string,
) {
  const rows = await db.boardSuggestion.findMany({
    where: { userId, batchId, status: "PENDING" },
    orderBy: { position: "asc" },
    select: { id: true, name: true, about: true, noteCount: true, position: true },
  });
  return rows.map(({ id, name, about, noteCount, position }) => ({
    id,
    name,
    position,
    reason: suggestionReason(about, noteCount),
  }));
}

/** The panel asks for suggestions. Starts at most one job; never calls the AI itself. */
export async function startSuggestions(
  userId: string,
  deps: StartSuggestionsDeps = defaultStartDeps(),
): Promise<SuggestionStart> {
  const { db } = deps;
  const now = deps.now();
  const connection = await db.llmConnection.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (connection?.status !== "CONNECTED") return { state: "no_llm" };

  // Reuse (req. 16, D204): the newest batch, under 24 h old, still pending, no new note since.
  const latest = await db.boardSuggestion.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { batchId: true, createdAt: true },
  });
  if (latest && now.getTime() - latest.createdAt.getTime() < REUSE_MS) {
    const newer = await db.note.count({ where: { userId, createdAt: { gt: latest.createdAt } } });
    if (newer === 0) {
      const cards = await pendingCards(db, userId, latest.batchId);
      if (cards.length > 0) return { state: "ready", batchId: latest.batchId, cards };
    }
  }

  const boss = await deps.boss();
  const userJobs = await boss.findJobs<{ userId: string; batchId: string }>(queue(), {
    data: { userId },
  });
  const running = userJobs.find((job) => LIVE_STATES.has(job.state));
  if (running) return { state: "queued", batchId: running.data.batchId };

  const notes = await suggestionNotes(db, userId, now);
  if (notes.length < MIN_SUGGESTION_NOTES) return { state: "too_few" };

  // The limit counts requests that started a job today, whatever came of them (D205).
  const settings = await db.settings.findUnique({ where: { userId }, select: { timeZone: true } });
  const dayStart = startOfLocalDay(now, settings?.timeZone ?? DEFAULT_TIME_ZONE);
  const today = userJobs.filter((job) => new Date(job.createdOn) >= dayStart).length;
  if (today >= DAILY_SUGGESTION_LIMIT) return { state: "limit" };

  const batchId = deps.newId();
  const id = await enqueue("suggestBoards", { userId, batchId }, boss);
  if (id) return { state: "queued", batchId };
  // Another request won the race: follow its job.
  const other = (await boss.findJobs<{ batchId: string }>(queue(), { data: { userId } })).find(
    (job) => LIVE_STATES.has(job.state),
  );
  return other ? { state: "queued", batchId: other.data.batchId } : { state: "limit" };
}

/** Midnight of `now`'s day in the user's time zone. */
function startOfLocalDay(now: Date, timeZone: string): Date {
  const [year, month, day] = localDay(now, timeZone).split("-").map(Number);
  return zonedToUtc({ year, month, day, hour: 0, minute: 0 }, timeZone);
}

/**
 * The panel polls this while the job runs (req. 16). Saved cards mean the job is done;
 * otherwise the job's state says whether to keep waiting. Only the user's own batch.
 */
export async function readSuggestionBatch(
  userId: string,
  batchId: string,
  deps: Pick<StartSuggestionsDeps, "db" | "boss"> = defaultStartDeps(),
): Promise<SuggestionPoll> {
  const saved = await deps.db.boardSuggestion.count({ where: { userId, batchId } });
  if (saved > 0) return { state: "ready", cards: await pendingCards(deps.db, userId, batchId) };
  const boss = await deps.boss();
  const [job] = await boss.findJobs(queue(), { data: { userId, batchId } });
  if (!job) return { state: "failed" };
  if (LIVE_STATES.has(job.state)) return { state: "running" };
  // Done with nothing saved: no theme, or too few notes by then. Failed or cancelled: error.
  return job.state === "completed" ? { state: "ready", cards: [] } : { state: "failed" };
}

/** The cards were rendered (req. 23): stamp `shownAt` once. Other users' ids do nothing. */
export async function markSuggestionsShown(
  db: Pick<PrismaClient, "boardSuggestion">,
  userId: string,
  ids: string[],
  now: Date = new Date(),
): Promise<number> {
  if (ids.length === 0) return 0;
  const { count } = await db.boardSuggestion.updateMany({
    where: { userId, id: { in: ids }, shownAt: null },
    data: { shownAt: now },
  });
  return count;
}

/**
 * The daily clean-up (req. 24, D208): a pending card shown 7 days ago or more expires.
 * Cards never shown stay pending until a newer batch replaces them. Runs with the admin
 * clean-up job, but lives here: admin code reads suggestions only through
 * `src/server/admin/suggestions.ts` (D209).
 */
export async function expireShownSuggestions(
  db: Pick<PrismaClient, "boardSuggestion">,
  now: Date = new Date(),
): Promise<number> {
  const { count } = await db.boardSuggestion.updateMany({
    where: {
      status: "PENDING",
      shownAt: { lte: new Date(now.getTime() - SUGGESTION_EXPIRY_DAYS * 24 * 60 * 60_000) },
    },
    data: { status: "EXPIRED" },
  });
  return count;
}
