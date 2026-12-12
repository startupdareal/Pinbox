import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { NO_ANSWER_DAYS } from "@/lib/awaiting";
import { getDb } from "../db";
import { log as rootLog, type Logger } from "../log";

// Note lifecycle (PRD req. 29, task 4.6): open notes leave the board on their own when
//   - Needs reply: the user has replied in the thread (Thread.userReplied, D11). With
//     "Aguardando resposta" on, not while that reply waits for its analysis: it may turn
//     the note into one (PRD 0005 req. 9, D106);
//   - Deadline: the due date passed by more than 1 day, in the user's time zone;
//   - Good to know: the thread's last message is more than 7 days old (D21).
// Aguardando resposta notes never expire here (D11 changed). Their cycle closes instead:
// 30 days after the last send with no reply, outcome NO_ANSWER and the note DONE, "Sem
// resposta" (PRD 0005 req. 17, D93). A follow-up starts the 30 days again.
// They become EXPIRED, which the board doesn't show. Runs after every sync and once a day
// just after the user's midnight (jobs/schedules.ts). Safe to run any number of times.
//
// It never brings a note back: when a new message arrives, sync queues the thread for
// analysis (5.3), which decides the note again.

export const GOOD_TO_KNOW_DAYS = 7;
/** "Passed by more than 1 day": the due date and the day after it still show it. */
export const DEADLINE_GRACE_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type LifecycleDeps = {
  db: Pick<PrismaClient, "note" | "settings" | "followUp" | "$transaction">;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): LifecycleDeps {
  return { db: getDb(), now: () => new Date(), log: rootLog.child({ job: "note-lifecycle" }) };
}

/** Today's date in a time zone, as midnight UTC (how Prisma reads a @db.Date column). */
export function localDate(now: Date, timeZone: string): Date {
  let formatted: string;
  try {
    formatted = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  } catch {
    formatted = new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIME_ZONE }).format(now);
  }
  return new Date(`${formatted}T00:00:00Z`);
}

/** The `where` for each rule. Exported so the tests read the same rules. */
export function expiryRules(now: Date, today: Date, { awaitingOn = false } = {}) {
  const open = { status: "OPEN" } as const;
  return {
    replied: {
      ...open,
      category: "NEEDS_REPLY",
      thread: awaitingOn
        ? { userReplied: true, analysisState: { not: "PENDING" } }
        : { userReplied: true },
    },
    // Due 10 Dec: still shown on the 10th and 11th, gone from the 12th.
    deadlinePassed: {
      ...open,
      category: "DEADLINE",
      dueDate: { lt: new Date(today.getTime() - DEADLINE_GRACE_DAYS * DAY_MS) },
    },
    // D21: not a note the user brought back with "Deveria estar no quadro"; those wait
    // for "Concluído", or they would vanish right after the click.
    oldNews: {
      ...open,
      category: "GOOD_TO_KNOW",
      override: { not: "SHOULD_BE_ON_BOARD" },
      sortAt: { lt: new Date(now.getTime() - GOOD_TO_KNOW_DAYS * DAY_MS) },
    },
  } satisfies Record<string, Prisma.NoteWhereInput>;
}

/** PRD 0005 req. 17: open cycles whose last send is more than 30 days old. */
export function noAnswerRule(now: Date) {
  const cutoff = new Date(now.getTime() - NO_ANSWER_DAYS * DAY_MS);
  return {
    outcome: "OPEN",
    closedAt: null,
    note: { status: "OPEN" },
    // lastNudgeAt, when set, is never before sentAt: max(sentAt, lastNudgeAt) < cutoff.
    OR: [{ lastNudgeAt: null, sentAt: { lt: cutoff } }, { lastNudgeAt: { lt: cutoff } }],
  } satisfies Prisma.FollowUpWhereInput;
}

export type LifecycleResult = {
  replied: number;
  deadlinePassed: number;
  oldNews: number;
  noAnswer: number;
};

export async function runNoteLifecycle(
  userId: string,
  deps: LifecycleDeps = defaultDeps(),
): Promise<LifecycleResult> {
  const now = deps.now();
  const settings = await deps.db.settings.findUnique({
    where: { userId },
    select: { timeZone: true, showAwaitingReply: true },
  });
  const today = localDate(now, settings?.timeZone ?? DEFAULT_TIME_ZONE);
  const rules = expiryRules(now, today, { awaitingOn: settings?.showAwaitingReply ?? true });

  const result: LifecycleResult = { replied: 0, deadlinePassed: 0, oldNews: 0, noAnswer: 0 };
  for (const name of Object.keys(rules) as (keyof typeof rules)[]) {
    const { count } = await deps.db.note.updateMany({
      where: { userId, ...rules[name] },
      data: { status: "EXPIRED", statusChangedAt: now },
    });
    result[name] = count;
  }
  result.noAnswer = await closeUnanswered(deps, userId, now);
  const total = result.replied + result.deadlinePassed + result.oldNews + result.noAnswer;
  if (total > 0) deps.log.info("notes expired", { userId, ...result });
  else deps.log.debug("no notes to expire", { userId });
  return result;
}

/** Closes the cycles nobody answered in 30 days, with their notes (req. 17). */
async function closeUnanswered(deps: LifecycleDeps, userId: string, now: Date): Promise<number> {
  return deps.db.$transaction(async (tx) => {
    const stale = await tx.followUp.findMany({
      where: { userId, ...noAnswerRule(now) },
      select: { id: true, noteId: true },
    });
    if (stale.length === 0) return 0;
    await tx.followUp.updateMany({
      where: { id: { in: stale.map((c) => c.id) } },
      data: { outcome: "NO_ANSWER", closedAt: now },
    });
    await tx.note.updateMany({
      where: { id: { in: stale.map((c) => c.noteId) }, status: "OPEN" },
      data: { status: "DONE", statusChangedAt: now },
    });
    return stale.length;
  });
}
