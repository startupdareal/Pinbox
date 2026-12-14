import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { isReadWindowDays } from "@/lib/read-window";
import { DEFAULT_FOLLOW_UP_DAYS, isFollowUpDays } from "@/lib/awaiting";
import { OPEN_CYCLE, recordNewMessages } from "../awaiting/cycle";
import { awaitingCandidate } from "../awaiting/prefilter";
import { refreshContacts, saveThreadContacts, threadPeople } from "../contacts/extract";
import type { GmailThread } from "./client";
import { parseMessage, type ParsedMessage } from "./parse";

// Saves one Gmail thread's metadata: the Thread row and a MessageMeta per message.
// Never stores a body (PRD §7). Used by the first sync (4.4) and ongoing sync (4.5).
//
// Idempotent: saving the same thread again changes nothing and asks for no new analysis.
// A thread needs analysis when Gmail's historyId for it moved past the one the current
// note was made from (Thread.analyzedHistoryId).

/**
 * Messages with these labels are not part of the conversation Pinbox shows: deleted or
 * spam (D10), unsent drafts, and chats (D10's `-in:chats`).
 */
export const HIDDEN_LABELS: ReadonlySet<string> = new Set(["TRASH", "SPAM", "DRAFT", "CHAT"]);

export type SaveThreadResult =
  /** Saved. `needsAnalysis`: queue the process-thread job for it. */
  | { saved: true; threadId: string; needsAnalysis: boolean }
  /** Nothing visible left in the thread (all in trash, spam, drafts…): not saved. */
  | { saved: false };

type Db = Pick<PrismaClient, "$transaction">;

function addressJson(list: ParsedMessage["to"]): Prisma.InputJsonValue {
  return list.map(({ name, email }) => ({ name, email }));
}

/** The thread's state from its messages (oldest first). Pure, for testing. */
export function summarizeThread(messages: ParsedMessage[]) {
  const inbound = messages.filter((message) => !message.isFromUser);
  const lastInboundAt = inbound.at(-1)?.sentAt ?? null;
  return {
    subject: messages[0]?.subject ?? "",
    messageCount: messages.length,
    firstMessageAt: messages[0].sentAt,
    lastMessageAt: messages.at(-1)!.sentAt,
    lastInboundAt,
    // D11: the user sent something after the newest message from someone else.
    userReplied:
      lastInboundAt !== null &&
      messages.some((m) => m.isFromUser && m.sentAt.getTime() > lastInboundAt.getTime()),
    // D10: threads where every message is the user's are stored, and analyzed only when
    // they pass the "Aguardando resposta" pre-filter (PRD 0005 req. 6–7).
    onlyFromUser: inbound.length === 0,
  };
}

/** The thread's messages Pinbox shows (not in trash, spam, drafts or chats), oldest first. */
export function visibleMessages(thread: GmailThread, userEmail: string): ParsedMessage[] {
  return (thread.messages ?? [])
    .filter((message) => !(message.labelIds ?? []).some((label) => HIDDEN_LABELS.has(label)))
    .map((message) => parseMessage(message, userEmail))
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
}

/** The newest historyId Gmail reported for the thread or any of its messages. */
export function threadHistoryId(thread: GmailThread): bigint | null {
  const ids = [thread.historyId, ...(thread.messages ?? []).map((m) => m.historyId)]
    .filter((id): id is string => !!id && /^\d+$/.test(id))
    .map((id) => BigInt(id));
  return ids.length ? ids.reduce((max, id) => (id > max ? id : max)) : null;
}

export type SaveThreadOptions = {
  /**
   * The thread was fetched in "full" format, so its MIME parts (and attachment names) are
   * there. A "metadata" fetch has headers only: then names already stored are kept, and
   * new messages start with none until the full fetch in processing (5.3) fills them in.
   */
  hasParts: boolean;
  /** The clock, for the pre-filter's reading window. */
  now?: Date;
};

export async function saveThread(
  db: Db,
  userId: string,
  userEmail: string,
  thread: GmailThread,
  { hasParts, now = new Date() }: SaveThreadOptions,
): Promise<SaveThreadResult> {
  const messages = visibleMessages(thread, userEmail);
  if (messages.length === 0) return { saved: false };

  const summary = summarizeThread(messages);
  const historyId = threadHistoryId(thread);
  const fields = {
    subject: summary.subject,
    messageCount: summary.messageCount,
    firstMessageAt: summary.firstMessageAt,
    lastMessageAt: summary.lastMessageAt,
    lastInboundAt: summary.lastInboundAt,
    userReplied: summary.userReplied,
    historyId,
  };

  return db.$transaction(async (tx) => {
    const existing = await tx.thread.findUnique({
      where: { userId_gmailThreadId: { userId, gmailThreadId: thread.id } },
      select: { id: true, analyzedHistoryId: true, analysisState: true },
    });

    // PRD 0005 req. 6–7 (D10 changed): a thread of only the user's messages goes to the AI
    // when it may be waiting for a reply; otherwise it makes no AI call, as before.
    let notNeeded = false;
    if (summary.onlyFromUser) {
      const row = await tx.settings.findUnique({
        where: { userId },
        select: { showAwaitingReply: true, readWindowDays: true },
      });
      const settings = {
        showAwaitingReply: row?.showAwaitingReply ?? DEFAULT_SETTINGS.showAwaitingReply,
        readWindowDays:
          row && isReadWindowDays(row.readWindowDays)
            ? row.readWindowDays
            : DEFAULT_SETTINGS.readWindowDays,
      };
      notNeeded = !awaitingCandidate(messages, settings, userEmail, now).candidate;
    }

    // PRD 0005 D101: new messages on a thread whose cycle is open are read by headers and
    // sender. Only a reply (or a send after a bounce) goes to the AI; a follow-up, an
    // out-of-office or a bounce leaves the post-it as it is. Also with the switch off (D112).
    let cycleHandled = false;
    if (existing) {
      const cycle = await tx.followUp.findFirst({
        where: { threadId: existing.id, ...OPEN_CYCLE, note: { status: "OPEN" } },
        orderBy: { sentAt: "desc" },
        select: { id: true, outcome: true, sentAt: true },
      });
      if (cycle) {
        const known = await tx.messageMeta.findMany({
          where: { threadId: existing.id },
          select: { gmailMessageId: true },
        });
        const knownIds = new Set(known.map((k) => k.gmailMessageId));
        const fresh = messages.filter(
          (m) => !knownIds.has(m.gmailMessageId) && m.sentAt > cycle.sentAt,
        );
        if (fresh.length) {
          const row = await tx.settings.findUnique({
            where: { userId },
            select: { followUpAfterBusinessDays: true, timeZone: true },
          });
          const days = row?.followUpAfterBusinessDays ?? DEFAULT_FOLLOW_UP_DAYS;
          const { analyze } = await recordNewMessages(tx, cycle, fresh, {
            followUpAfterBusinessDays: isFollowUpDays(days) ? days : DEFAULT_FOLLOW_UP_DAYS,
            timeZone: row?.timeZone ?? DEFAULT_SETTINGS.timeZone,
          });
          cycleHandled = !analyze;
        } else {
          // Nothing new (a label change, a repeated fetch): no reason to ask the AI again.
          cycleHandled = true;
        }
      }
    }

    const upToDate =
      existing?.analyzedHistoryId != null &&
      historyId !== null &&
      existing.analyzedHistoryId >= historyId;
    const analysis = cycleHandled
      ? {} // D101: no analysis; the note keeps its state.
      : notNeeded
        ? { analysisState: "NOT_NEEDED" as const }
        : upToDate
          ? {} // The current note was made from this version: leave its state alone.
          : { analysisState: "PENDING" as const, analysisAttempts: 0 };

    const saved = existing
      ? await tx.thread.update({
          where: { id: existing.id },
          data: { ...fields, ...analysis },
          select: { id: true },
        })
      : await tx.thread.create({
          data: { userId, gmailThreadId: thread.id, ...fields, ...analysis },
          select: { id: true },
        });

    // Messages deleted from the thread (or moved to trash) go; the rest are upserted.
    await tx.messageMeta.deleteMany({
      where: {
        threadId: saved.id,
        gmailMessageId: { notIn: messages.map((m) => m.gmailMessageId) },
      },
    });
    for (const message of messages) {
      const data = {
        sentAt: message.sentAt,
        fromName: message.from.name,
        fromEmail: message.from.email,
        toAddresses: addressJson(message.to),
        ccAddresses: addressJson(message.cc),
        labelIds: message.labelIds,
        isFromUser: message.isFromUser,
        isAutoReply: message.isAutoReply,
        isBounce: message.isBounce,
      };
      const names = hasParts ? { attachmentNames: message.attachmentNames } : {};
      await tx.messageMeta.upsert({
        where: { userId_gmailMessageId: { userId, gmailMessageId: message.gmailMessageId } },
        create: {
          userId,
          threadId: saved.id,
          gmailMessageId: message.gmailMessageId,
          attachmentNames: [],
          ...data,
          ...names,
        },
        update: { threadId: saved.id, ...data, ...names },
      });
    }

    // 8.1: the thread's people become contacts (From, To, Cc; not the user, not no-reply).
    await saveThreadContacts(tx, userId, saved.id, threadPeople(messages, userEmail));

    return {
      saved: true,
      threadId: saved.id,
      needsAnalysis: !cycleHandled && !notNeeded && !upToDate,
    };
  });
}

/**
 * D20: a thread deleted in Gmail, or with nothing visible left, leaves Pinbox with its
 * note and messages (cascade). Returns whether a row was removed.
 */
export async function removeThread(
  db: Pick<PrismaClient, "$transaction">,
  userId: string,
  gmailThreadId: string,
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    // Its people's totals are rebuilt without it; anyone left with no thread goes (8.1).
    const links = await tx.threadContact.findMany({
      where: { thread: { userId, gmailThreadId } },
      select: { contactId: true },
    });
    const { count } = await tx.thread.deleteMany({ where: { userId, gmailThreadId } });
    await refreshContacts(
      tx,
      links.map((l) => l.contactId),
    );
    return count > 0;
  });
}
