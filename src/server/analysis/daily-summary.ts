import { z } from "zod";
import type { AiLanguage, PrismaClient, SkipReason } from "@/generated/prisma/client";
import { getDb } from "../db";
import { LlmError } from "../llm/errors";
import { generateForUser, LlmNotConnectedError } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { localDate } from "../notes/lifecycle";
import { loadPrompt, renderPrompt } from "../prompts/loader";
import { AI_LANGUAGE_NAMES, todayLine } from "./classify-prompt";

// The daily summary (PRD req. 22–23, D15; task 5.5): once a day at the user's chosen time
// (jobs/schedules.ts), one paragraph about what arrived since the last summary, plus the
// "No seu quadro" and "Ignorados" counts. One row per user per local day.
//
// The LLM gets the notes Pinbox already wrote (category, title, summary, due date), never
// email bodies: no Gmail call. When nothing new reached the board, a fixed sentence is
// saved without calling the LLM (D15), and so it is when only skipped mail arrived.
//
// v2 (PRD 0005 req. 29): the paragraph ends with one sentence when emails the user sent
// are past their follow-up date. The LLM gets that count only, never names or text; the
// fixed sentences add it themselves. "Aguardando" post-its aren't note lines, and
// "No seu quadro" counts what "Todas" shows (req. 26): waiting ones aren't on it.

export const SUMMARY_MAX = 400;
/** Lines sent to the LLM; the rest are counted. */
const MAX_NOTE_LINES = 40;
const MAX_OUTPUT_TOKENS = 600;
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export const dailySummarySchema = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1)
      .max(SUMMARY_MAX)
      .describe(`One paragraph, two to four sentences, at most ${SUMMARY_MAX} characters.`),
  })
  .strict();

export type DailySummaryDeps = {
  db: Pick<PrismaClient, "dailySummary" | "note" | "settings" | "googleAccount" | "followUp">;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): DailySummaryDeps {
  return {
    db: getDb(),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ job: "daily-summary" }),
  };
}

export type DailySummaryResult =
  | { status: "written"; usedLlm: boolean; onBoard: number; skipped: number }
  | { status: "skipped"; reason: "no_account" | "first_sync_pending" | "already_done" | "no_llm" };

// ─── Fixed sentences (no LLM) ────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const fixedText: Record<
  AiLanguage,
  {
    nothing: string;
    onlySkipped: (skipped: number) => string;
    counts: (onBoard: number, skipped: number) => string;
    /** Appended to a fixed sentence when post-its are past their follow-up date. */
    due: (due: number) => string;
  }
> = {
  PT_BR: {
    nothing: "Nada novo chegou desde o último resumo.",
    onlySkipped: (s) =>
      `Desde o último resumo, só chegaram e-mails que não pedem sua atenção (${plural(s, "ignorado", "ignorados")}).`,
    counts: (b, s) =>
      `Desde o último resumo, ${plural(b, "conversa chegou ao seu quadro", "conversas chegaram ao seu quadro")} e ${plural(s, "e-mail foi ignorado", "e-mails foram ignorados")}.`,
    due: (n) =>
      n === 1
        ? "E uma pessoa ainda não respondeu você."
        : `E ${n} pessoas ainda não responderam você.`,
  },
  EN: {
    nothing: "Nothing new arrived since the last summary.",
    onlySkipped: (s) =>
      `Since the last summary, only mail that doesn't need you arrived (${plural(s, "skipped email", "skipped emails")}).`,
    counts: (b, s) =>
      `Since the last summary, ${plural(b, "conversation reached your board", "conversations reached your board")} and ${plural(s, "email was skipped", "emails were skipped")}.`,
    due: (n) =>
      n === 1
        ? "And one person still hasn't replied to you."
        : `And ${n} people still haven't replied to you.`,
  },
  ES: {
    nothing: "No llegó nada nuevo desde el último resumen.",
    onlySkipped: (s) =>
      `Desde el último resumen, solo llegaron correos que no requieren tu atención (${plural(s, "ignorado", "ignorados")}).`,
    counts: (b, s) =>
      `Desde el último resumen, ${plural(b, "conversación llegó a tu tablero", "conversaciones llegaron a tu tablero")} y ${plural(s, "correo fue ignorado", "correos fueron ignorados")}.`,
    due: (n) =>
      n === 1
        ? "Y una persona todavía no te respondió."
        : `Y ${n} personas todavía no te respondieron.`,
  },
};

// ─── Prompt input ────────────────────────────────────────────────────────────

type ArrivedNote = {
  category: string;
  title: string;
  summary: string;
  dueDate: Date | null;
};

/** "2026-12-09 08:00" in the time zone. */
function localDateTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/** One line per note, newest first; the oldest beyond the limit are counted. */
export function noteLines(notes: ArrivedNote[]): string {
  const lines = notes.slice(0, MAX_NOTE_LINES).map((n) => {
    const due = n.dueDate ? ` | due ${n.dueDate.toISOString().slice(0, 10)}` : "";
    return `- ${n.category.toLowerCase()} | ${n.title} | ${n.summary}${due}`;
  });
  if (notes.length > MAX_NOTE_LINES) lines.push(`(and ${notes.length - MAX_NOTE_LINES} more)`);
  return lines.join("\n");
}

export function skippedLine(reasons: (SkipReason | null)[]): string {
  if (reasons.length === 0) return "none";
  const counts = new Map<string, number>();
  for (const reason of reasons) {
    const key = (reason ?? "OTHER").toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const detail = [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([reason, n]) => `${n} ${reason}`)
    .join(", ");
  return `${reasons.length} (${detail})`;
}

// ─── The job ─────────────────────────────────────────────────────────────────

export async function runDailySummary(
  userId: string,
  deps: DailySummaryDeps = defaultDeps(),
): Promise<DailySummaryResult> {
  const log = deps.log.child({ userId });
  const [account, settings] = await Promise.all([
    deps.db.googleAccount.findUnique({
      where: { userId },
      select: { firstSyncCompletedAt: true },
    }),
    deps.db.settings.findUnique({
      where: { userId },
      select: { timeZone: true, aiLanguage: true, showAwaitingReply: true },
    }),
  ]);
  if (!account) return { status: "skipped", reason: "no_account" };
  if (!account.firstSyncCompletedAt) return { status: "skipped", reason: "first_sync_pending" };

  const timeZone = settings?.timeZone ?? DEFAULT_TIME_ZONE;
  const language = settings?.aiLanguage ?? "PT_BR";
  const now = deps.now();
  const date = localDate(now, timeZone);
  const existing = await deps.db.dailySummary.findUnique({
    where: { userId_date: { userId, date } },
    select: { id: true },
  });
  if (existing) return { status: "skipped", reason: "already_done" };

  // D15: the first summary starts where the first sync finished.
  const previous = await deps.db.dailySummary.findFirst({
    where: { userId },
    orderBy: { periodEnd: "desc" },
    select: { periodEnd: true },
  });
  const periodStart = previous?.periodEnd ?? account.firstSyncCompletedAt;

  const showAwaiting = settings?.showAwaitingReply ?? true;
  const [arrived, incomingOnBoard, skipped, due] = await Promise.all([
    deps.db.note.findMany({
      where: { userId, thread: { lastInboundAt: { gte: periodStart, lt: now } } },
      orderBy: { sortAt: "desc" },
      select: {
        category: true,
        skipReason: true,
        status: true,
        title: true,
        summary: true,
        dueDate: true,
      },
    }),
    deps.db.note.count({
      where: { userId, status: "OPEN", category: { notIn: ["SKIPPED", "AWAITING_REPLY"] } },
    }),
    deps.db.note.count({ where: { userId, status: "OPEN", category: "SKIPPED" } }),
    // Hora de cobrar (PRD 0005 req. 11): open cycles past `dueAt`; bounced ones aren't.
    showAwaiting
      ? deps.db.followUp.count({
          where: {
            userId,
            outcome: "OPEN",
            closedAt: null,
            dueAt: { lte: now },
            note: { status: "OPEN", category: "AWAITING_REPLY" },
          },
        })
      : 0,
  ]);
  const onBoard = incomingOnBoard + due;
  const boardNotes = arrived.filter(
    (n) => n.category !== "SKIPPED" && n.category !== "AWAITING_REPLY" && n.status === "OPEN",
  );
  const skippedReasons = arrived.filter((n) => n.category === "SKIPPED").map((n) => n.skipReason);
  const fixed = fixedText[language];

  let text: string;
  let promptVersion: string | null = null;
  if (boardNotes.length === 0) {
    text = skippedReasons.length ? fixed.onlySkipped(skippedReasons.length) : fixed.nothing;
    if (due > 0) text = `${text} ${fixed.due(due)}`;
  } else {
    const template = loadPrompt("daily-summary");
    const prompt = renderPrompt(template, {
      language: AI_LANGUAGE_NAMES[language],
      period: `since ${localDateTime(periodStart, timeZone)} (${timeZone})`,
      today: todayLine(now, timeZone),
      notes: noteLines(boardNotes),
      skipped: skippedLine(skippedReasons),
      on_board: String(onBoard),
      due: String(due),
    });
    try {
      const result = await deps.generate(userId, {
        schema: dailySummarySchema,
        schemaName: "daily_summary",
        purpose: "DAILY_SUMMARY",
        system: prompt.system,
        prompt: prompt.prompt,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      });
      text = result.data.summary;
      promptVersion = prompt.id;
    } catch (error) {
      if (
        error instanceof LlmNotConnectedError ||
        (error instanceof LlmError && error.breaksConnection)
      ) {
        // The board shows the "connect an AI" state (D2); try again tomorrow.
        return { status: "skipped", reason: "no_llm" };
      }
      if (!(error instanceof LlmError && error.kind === "INVALID_OUTPUT")) throw error;
      log.warn("daily summary: invalid answers, saving the counts instead");
      text = fixed.counts(boardNotes.length, skippedReasons.length);
      if (due > 0) text = `${text} ${fixed.due(due)}`;
    }
  }

  try {
    await deps.db.dailySummary.create({
      data: {
        userId,
        date,
        periodStart,
        periodEnd: now,
        text,
        onBoardCount: onBoard,
        skippedCount: skipped,
        promptVersion,
      },
    });
  } catch (error) {
    // Two runs on the same day (a retry racing a manual run): the first one wins.
    if ((error as { code?: string }).code === "P2002") {
      return { status: "skipped", reason: "already_done" };
    }
    throw error;
  }
  log.info("daily summary written", {
    usedLlm: promptVersion !== null,
    arrived: boardNotes.length,
    skippedArrived: skippedReasons.length,
  });
  return { status: "written", usedLlm: promptVersion !== null, onBoard, skipped };
}
