// "Aguardando resposta" (PRD 0005): emails the user sent that are still waiting for a
// reply. The feature's fixed numbers, and the post-it's state, in one place.

import type { FollowUpOutcome } from "@/generated/prisma/enums";
import type { BoardAwaiting } from "./board";
import { addBusinessDays } from "./business-days";

/** "Avisar para cobrar depois de": business days (PRD 0005 req. 3, D89). */
export const FOLLOW_UP_DAYS = [2, 3, 5, 7] as const;
export type FollowUpDays = (typeof FOLLOW_UP_DAYS)[number];
export const DEFAULT_FOLLOW_UP_DAYS: FollowUpDays = 3;

export const isFollowUpDays = (value: number): value is FollowUpDays =>
  (FOLLOW_UP_DAYS as readonly number[]).includes(value);

/** Calendar days of silence after the last send before the cycle closes (req. 17, D93). */
export const NO_ANSWER_DAYS = 30;

/** Sent emails to more recipients than this (To + Cc) never become post-its (req. 7, D94). */
export const AWAITING_MAX_RECIPIENTS = 10;

/** The longest `waitFor` line the AI may write (req. 2, D110). */
export const WAIT_FOR_MAX_CHARS = 60;

/** When the current wait started: the send, or the last follow-up (req. 11, 13). */
export function waitingSince(cycle: { sentAt: Date; lastNudgeAt: Date | null }): Date {
  return cycle.lastNudgeAt && cycle.lastNudgeAt > cycle.sentAt ? cycle.lastNudgeAt : cycle.sentAt;
}

/** `dueAt` = max(sentAt, lastNudgeAt) + N business days (req. 2, 13). */
export function dueAtFor(
  cycle: { sentAt: Date; lastNudgeAt: Date | null },
  businessDays: number,
  timeZone: string,
): Date {
  return addBusinessDays(waitingSince(cycle), businessDays, timeZone);
}

/**
 * What an open post-it shows (req. 11), computed when read, so no job is needed for it:
 * Aguardando until `dueAt`, Hora de cobrar from then, Não foi entregue after a bounce.
 */
export type AwaitingState = "WAITING" | "DUE" | "UNDELIVERED";

export function awaitingState(
  cycle: { outcome: FollowUpOutcome; dueAt: Date },
  now: Date,
): AwaitingState {
  if (cycle.outcome === "BOUNCED") return "UNDELIVERED";
  return now.getTime() >= cycle.dueAt.getTime() ? "DUE" : "WAITING";
}

// ─── The post-it's cycle, for the board and the conversation page ─────────────

/** A cycle row as `boardAwaiting` reads it (the server's LATEST_CYCLE, the demo's cycles). */
export type CycleRow = {
  outcome: BoardAwaiting["outcome"];
  sentAt: Date;
  lastNudgeAt: Date | null;
  dueAt: Date;
  bouncedAt: Date | null;
  autoReplyAt: Date | null;
  waitFor: string;
  recipientName: string | null;
  recipientCompany: string | null;
  recipientEmail: string;
  nudgesInThread: number;
  nudgesOffChannel: number;
};

/** The post-it's cycle as the page gets it; the state only while it's open (req. 11). */
export function boardAwaiting(
  cycle: CycleRow,
  open: boolean,
  now: Date,
  { gmailUrl }: { gmailUrl: string },
): BoardAwaiting {
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    state: open ? awaitingState(cycle, now) : null,
    outcome: cycle.outcome,
    sentAt: cycle.sentAt.toISOString(),
    lastNudgeAt: iso(cycle.lastNudgeAt),
    dueAt: cycle.dueAt.toISOString(),
    bouncedAt: iso(cycle.bouncedAt),
    autoReplyAt: iso(cycle.autoReplyAt),
    waitFor: cycle.waitFor,
    recipient: {
      name: cycle.recipientName,
      email: cycle.recipientEmail,
      company: cycle.recipientCompany,
    },
    nudgesInThread: cycle.nudgesInThread,
    nudgesOffChannel: cycle.nudgesOffChannel,
    gmailUrl,
  };
}

/**
 * Where the post-it sorts (req. 26): Hora de cobrar by `dueAt`, Não foi entregue by the
 * bounce, a waiting one by the last send. Every key is in the past, so "newest first"
 * puts the ones that just became due at the top.
 */
export function awaitingSortAt(awaiting: BoardAwaiting): Date {
  if (awaiting.state === "UNDELIVERED" && awaiting.bouncedAt) return new Date(awaiting.bouncedAt);
  if (awaiting.state === "DUE") return new Date(awaiting.dueAt);
  return waitingSince({
    sentAt: new Date(awaiting.sentAt),
    lastNudgeAt: awaiting.lastNudgeAt ? new Date(awaiting.lastNudgeAt) : null,
  });
}
