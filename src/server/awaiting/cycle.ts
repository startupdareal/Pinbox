// "Aguardando resposta" cycles (PRD 0005 req. 2, D96–D101): one FollowUp per wait. Pure
// helpers read a thread's messages; the DB helpers write inside the caller's transaction.
// Dates and flags only: never email text or the follow-up text.

import type { Prisma } from "@/generated/prisma/client";
import { dueAtFor } from "@/lib/awaiting";
import { companyFromDomain, isNoReply } from "../contacts/extract";
import type { Address } from "../gmail/parse";
import { recipientsOf, type PrefilterMessage } from "./prefilter";

/** A cycle still on the board: waiting, or bounced and not replaced by a newer send (D97). */
export const OPEN_CYCLE = {
  outcome: { in: ["OPEN", "BOUNCED"] },
  closedAt: null,
} satisfies Prisma.FollowUpWhereInput;

export type CycleMessage = PrefilterMessage & { from: Address };

export type CycleFacts = {
  /** The first message of the user's last unbroken run (D99). */
  sentAt: Date;
  /** The later messages of that run: follow-ups in the thread (D99). */
  nudges: Date[];
  autoReplyAt: Date | null;
  bouncedAt: Date | null;
  recipientEmail: string;
  /** The recipient's display name in the headers, the fallback for the AI's (D98). */
  recipientHeaderName: string | null;
};

/**
 * What the thread says about the wait (D99, D100), or null when the user's message isn't
 * the last one. Out-of-office replies don't break the user's run. A bounce after the run
 * belongs to it (Não foi entregue); one before it ends it, since the user wrote again
 * after the failed delivery (req. 20). Oldest first.
 */
export function cycleFacts(
  messages: readonly CycleMessage[],
  userEmail: string,
): CycleFacts | null {
  const run: CycleMessage[] = [];
  let autoReplyAt: Date | null = null;
  let bouncedAt: Date | null = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.isBounce && run.length > 0) break;
    // Only the ones after the cycle's start count; checked once the start is known.
    if (m.isAutoReply || m.isBounce) continue;
    if (!m.isFromUser) break;
    run.unshift(m);
  }
  if (run.length === 0) return null;
  const first = run[0];
  for (const m of messages) {
    if (m.sentAt < first.sentAt) continue;
    if (m.isAutoReply && (!autoReplyAt || m.sentAt > autoReplyAt)) autoReplyAt = m.sentAt;
    if (m.isBounce && (!bouncedAt || m.sentAt > bouncedAt)) bouncedAt = m.sentAt;
  }
  // D98: the first To address that isn't the user's, preferring a person over a robot.
  const recipients = recipientsOf(first, userEmail);
  const recipientEmail = recipients.find((email) => !isNoReply(email)) ?? recipients[0];
  if (!recipientEmail) return null;
  const header = [...first.to, ...first.cc].find(
    (a) => a.email.trim().toLowerCase() === recipientEmail,
  );
  return {
    sentAt: first.sentAt,
    nudges: run.slice(1).map((m) => m.sentAt),
    autoReplyAt,
    bouncedAt,
    recipientEmail,
    recipientHeaderName: header?.name?.trim() || null,
  };
}

export type OpenCycleInput = {
  userId: string;
  noteId: string;
  threadId: string;
  facts: CycleFacts;
  waitFor: string;
  /** The AI's "recipient" (D98); null falls back to the headers and the domain. */
  recipient: { name: string; company: string | null } | null;
  followUpAfterBusinessDays: number;
  timeZone: string;
  now: Date;
};

type Tx = Pick<Prisma.TransactionClient, "followUp" | "followUpNudge">;

/**
 * Opens the note's cycle from an `awaiting_reply` analysis (req. 2, D99). A note has at
 * most one open cycle (D97): an open one is refreshed in place, keeping follow-ups made
 * outside the thread, and a bounced one the user wrote past is closed (req. 20).
 */
export async function openCycle(tx: Tx, input: OpenCycleInput): Promise<{ followUpId: string }> {
  const { facts } = input;
  const bounced = facts.bouncedAt !== null;
  const recipientName = input.recipient?.name ?? facts.recipientHeaderName;
  const recipientCompany = input.recipient
    ? input.recipient.company
    : companyFromDomain(facts.recipientEmail);
  const fields = {
    waitFor: input.waitFor,
    recipientName,
    recipientCompany,
    recipientEmail: facts.recipientEmail,
    autoReplyAt: facts.autoReplyAt,
    bouncedAt: facts.bouncedAt,
    outcome: bounced ? ("BOUNCED" as const) : ("OPEN" as const),
  };

  const current = await tx.followUp.findFirst({
    where: { noteId: input.noteId, ...OPEN_CYCLE },
    orderBy: { sentAt: "desc" },
    select: { id: true, sentAt: true },
  });
  let followUpId: string;
  if (current && current.sentAt.getTime() === facts.sentAt.getTime()) {
    followUpId = current.id;
    await tx.followUp.update({ where: { id: followUpId }, data: fields });
    await tx.followUpNudge.deleteMany({ where: { followUpId, offChannel: false } });
  } else {
    if (current) {
      await tx.followUp.update({ where: { id: current.id }, data: { closedAt: input.now } });
    }
    const created = await tx.followUp.create({
      data: {
        userId: input.userId,
        noteId: input.noteId,
        threadId: input.threadId,
        sentAt: facts.sentAt,
        dueAt: facts.sentAt, // set below, with the follow-ups
        ...fields,
      },
      select: { id: true },
    });
    followUpId = created.id;
  }
  if (facts.nudges.length) {
    await tx.followUpNudge.createMany({
      data: facts.nudges.map((at) => ({ followUpId, at, offChannel: false })),
    });
  }
  await recountCycle(tx, followUpId, input.followUpAfterBusinessDays, input.timeZone);
  return { followUpId };
}

/** D96: the counts, `lastNudgeAt` and `dueAt` from the follow-up rows. */
export async function recountCycle(
  tx: Tx,
  followUpId: string,
  followUpAfterBusinessDays: number,
  timeZone: string,
): Promise<void> {
  const [cycle, nudges] = await Promise.all([
    tx.followUp.findUniqueOrThrow({ where: { id: followUpId }, select: { sentAt: true } }),
    tx.followUpNudge.findMany({
      where: { followUpId },
      select: { at: true, offChannel: true },
      orderBy: { at: "asc" },
    }),
  ]);
  const lastNudgeAt = nudges.at(-1)?.at ?? null;
  await tx.followUp.update({
    where: { id: followUpId },
    data: {
      nudgesInThread: nudges.filter((n) => !n.offChannel).length,
      nudgesOffChannel: nudges.filter((n) => n.offChannel).length,
      lastNudgeAt,
      dueAt: dueAtFor({ sentAt: cycle.sentAt, lastNudgeAt }, followUpAfterBusinessDays, timeZone),
    },
  });
}

export type NewMessagesResult = {
  /** The thread goes to the AI: a reply arrived, or the user wrote again after a bounce. */
  analyze: boolean;
};

/**
 * D101: what the sync does with a thread's new messages while its cycle is open, by
 * headers and sender only, without the AI. Oldest first; only messages after `sentAt`.
 *   - the user's own message: a follow-up in the thread (req. 14), or, after a bounce,
 *     a new send that the analysis turns into a new cycle (req. 20);
 *   - an out-of-office: `autoReplyAt` (req. 19);
 *   - a bounce: `BOUNCED`, `bouncedAt` (req. 20);
 *   - anyone else, any recipient: the reply (req. 18): `ANSWERED`, `answeredAt`.
 */
export async function recordNewMessages(
  tx: Tx,
  cycle: { id: string; outcome: "OPEN" | "BOUNCED" | string },
  messages: readonly CycleMessage[],
  settings: { followUpAfterBusinessDays: number; timeZone: string },
): Promise<NewMessagesResult> {
  let outcome = cycle.outcome;
  const data: Prisma.FollowUpUpdateInput = {};
  const nudges: Date[] = [];
  let analyze = false;
  for (const m of messages) {
    if (m.isBounce) {
      outcome = "BOUNCED";
      data.outcome = "BOUNCED";
      data.bouncedAt = m.sentAt;
    } else if (m.isAutoReply) {
      data.autoReplyAt = m.sentAt;
    } else if (m.isFromUser) {
      if (outcome === "BOUNCED") {
        analyze = true;
        break;
      }
      nudges.push(m.sentAt);
    } else {
      data.outcome = "ANSWERED";
      data.answeredAt = m.sentAt;
      analyze = true;
      break;
    }
  }
  if (Object.keys(data).length) await tx.followUp.update({ where: { id: cycle.id }, data });
  if (nudges.length) {
    await tx.followUpNudge.createMany({
      data: nudges.map((at) => ({ followUpId: cycle.id, at, offChannel: false })),
    });
    await recountCycle(tx, cycle.id, settings.followUpAfterBusinessDays, settings.timeZone);
  }
  return { analyze };
}
