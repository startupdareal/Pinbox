import type { PrismaClient } from "@/generated/prisma/client";
import { GoogleReconnectRequired } from "../auth/google-tokens";
import { getDb } from "../db";
import { enqueue } from "../jobs/queue";
import { log as rootLog, type Logger } from "../log";
import {
  createGmailClient,
  createLimiter,
  GmailApiError,
  type GmailClient,
  type GmailHistoryRecord,
} from "./client";
import { importRecentThreads, METADATA_HEADERS, shouldRetry, syncErrorCode } from "./first-sync";
import { HIDDEN_LABELS, removeThread, saveThread } from "./save-thread";

// Ongoing sync (PRD req. 10, task 4.5): what changed in Gmail since the saved historyId,
// on the schedule the user picked in Settings (jobs/schedules.ts). Runs in the worker.
//
// Idempotent (PRD "Idempotency"): every changed thread is fetched again and saved with
// saveThread, which compares Gmail's historyId for the thread with the one its note was
// made from. Seeing the same history event twice saves the same rows and queues nothing
// new. The account's historyId only moves forward after every thread is saved, so a
// failure part-way through just redoes the same work next time.

const HISTORY_PAGE_SIZE = 500;
/** The changes that can alter a thread's messages, labels (inbox, trash, sent…) or both. */
const HISTORY_TYPES = ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"] as const;
const THREAD_CONCURRENCY = 4;

export type HistorySyncDeps = {
  db: Pick<PrismaClient, "googleAccount" | "thread" | "$transaction">;
  gmail: (
    userId: string,
  ) => Pick<GmailClient, "getProfile" | "listThreads" | "getThread" | "listHistory">;
  queueThread: (payload: { userId: string; threadId: string }) => Promise<unknown>;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): HistorySyncDeps {
  return {
    db: getDb(),
    gmail: (userId) => createGmailClient(userId),
    queueThread: (payload) => enqueue("processThread", payload),
    now: () => new Date(),
    log: rootLog.child({ job: "gmail-history-sync" }),
  };
}

export type HistorySyncResult =
  | {
      status: "done";
      /** Threads named by the history records. */
      changed: number;
      saved: number;
      removed: number;
      queued: number;
      /** Changes to threads Pinbox doesn't have and that got no new message: ignored. */
      ignored: number;
    }
  /** D12: Gmail no longer had our historyId, so the 30-day import ran again. */
  | { status: "resynced"; saved: number; queued: number }
  | {
      status: "skipped";
      reason:
        "no_account" | "not_active" | "first_sync_pending" | "needs_reconnect" | "gmail_refused";
    };

/**
 * Gmail thread ids touched by these records, which of them got a new message, and which
 * had a message leave spam, trash, drafts or chats (`unhidden`): an email marked "not
 * spam" or restored from the trash, which Pinbox skipped while it was hidden.
 */
export function changedThreads(records: GmailHistoryRecord[]) {
  const all = new Set<string>();
  const withNewMessage = new Set<string>();
  const unhidden = new Set<string>();
  for (const record of records) {
    for (const { threadId } of record.messages ?? []) all.add(threadId);
    for (const { message } of record.messagesAdded ?? []) {
      all.add(message.threadId);
      withNewMessage.add(message.threadId);
    }
    for (const list of [record.messagesDeleted, record.labelsAdded]) {
      for (const { message } of list ?? []) all.add(message.threadId);
    }
    for (const { message, labelIds } of record.labelsRemoved ?? []) {
      all.add(message.threadId);
      if ((labelIds ?? []).some((label) => HIDDEN_LABELS.has(label)))
        unhidden.add(message.threadId);
    }
  }
  return { all, withNewMessage, unhidden };
}

export async function runHistorySync(
  userId: string,
  deps: HistorySyncDeps = defaultDeps(),
): Promise<HistorySyncResult> {
  const log = deps.log.child({ userId });
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: { status: true, email: true, firstSyncCompletedAt: true, historyId: true },
  });
  if (!account) return { status: "skipped", reason: "no_account" };
  if (account.status !== "ACTIVE") return { status: "skipped", reason: "not_active" };
  // The first import sets the historyId; until it's done there's nothing to continue from.
  if (!account.firstSyncCompletedAt || account.historyId === null) {
    return { status: "skipped", reason: "first_sync_pending" };
  }

  const started = deps.now();
  await deps.db.googleAccount.update({
    where: { userId },
    data: { syncState: "SYNCING", lastSyncError: null },
  });

  try {
    const gmail = deps.gmail(userId);
    const result = await syncFrom(userId, account.email, account.historyId, gmail, deps, log);
    await deps.db.googleAccount.update({
      where: { userId },
      data: {
        syncState: "IDLE",
        historyId: result.historyId,
        lastSyncedAt: deps.now(),
        lastSyncError: null,
      },
    });
    const summary = withoutHistoryId(result);
    log.info("history sync done", { ...summary, ms: deps.now().getTime() - started.getTime() });
    return summary;
  } catch (error) {
    const errorCode = syncErrorCode(error);
    await deps.db.googleAccount.update({
      where: { userId },
      // When it happened, for the admin drawer (PRD 0006 req. 28, D153).
      data: { syncState: "ERROR", lastSyncError: errorCode, lastSyncErrorAt: deps.now() },
    });
    if (error instanceof GoogleReconnectRequired) {
      log.warn("history sync stopped: Google account needs reconnecting", {
        reason: error.reason,
      });
      return { status: "skipped", reason: "needs_reconnect" };
    }
    log.error("history sync failed", { errorCode, err: error });
    if (error instanceof GmailApiError && !shouldRetry(error)) {
      return { status: "skipped", reason: "gmail_refused" };
    }
    throw error; // pg-boss retries (jobs.historySync.defaults); the next schedule does too
  }
}

type SyncOutcome =
  | (Extract<HistorySyncResult, { status: "done" }> & { historyId: bigint })
  | (Extract<HistorySyncResult, { status: "resynced" }> & { historyId: bigint });

function withoutHistoryId(outcome: SyncOutcome): HistorySyncResult {
  if (outcome.status === "resynced") {
    return { status: "resynced", saved: outcome.saved, queued: outcome.queued };
  }
  const { changed, saved, removed, queued, ignored } = outcome;
  return { status: "done", changed, saved, removed, queued, ignored };
}

async function syncFrom(
  userId: string,
  userEmail: string,
  startHistoryId: bigint,
  gmail: ReturnType<HistorySyncDeps["gmail"]>,
  deps: HistorySyncDeps,
  log: Logger,
): Promise<SyncOutcome> {
  const records: GmailHistoryRecord[] = [];
  let latest = startHistoryId;
  let pageToken: string | undefined;
  try {
    do {
      const page = await gmail.listHistory({
        startHistoryId: startHistoryId.toString(),
        historyTypes: HISTORY_TYPES,
        maxResults: HISTORY_PAGE_SIZE,
        pageToken,
      });
      records.push(...page.history);
      const pageLatest = BigInt(page.historyId);
      if (pageLatest > latest) latest = pageLatest;
      pageToken = page.nextPageToken;
    } while (pageToken);
  } catch (error) {
    if (error instanceof GmailApiError && error.kind === "NOT_FOUND") {
      // D12: the historyId is too old for Gmail (it keeps about a week). Import the last
      // 30 days again; saving is idempotent, so nothing is duplicated.
      log.warn("historyId expired, running the 30-day import again");
      const imported = await importRecentThreads(userId, deps, log);
      return {
        status: "resynced",
        saved: imported.saved,
        queued: imported.queued,
        historyId: imported.historyId,
      };
    }
    throw error;
  }

  const { all, withNewMessage, unhidden } = changedThreads(records);
  const stored = new Set(
    (
      await deps.db.thread.findMany({
        where: { userId, gmailThreadId: { in: [...all] } },
        select: { gmailThreadId: true },
      })
    ).map((t) => t.gmailThreadId),
  );
  // A label change on a thread Pinbox never imported (an old email archived, say) isn't
  // a reason to import it. A new message is, and so is a message leaving spam, trash,
  // drafts or chats: Pinbox skipped it while it was hidden, and Gmail won't report it as
  // new again.
  const relevant = [...all].filter(
    (id) => stored.has(id) || withNewMessage.has(id) || unhidden.has(id),
  );

  const counts = { saved: 0, removed: 0, queued: 0 };
  const limit = createLimiter(THREAD_CONCURRENCY);
  const results = await Promise.allSettled(
    relevant.map((gmailThreadId) =>
      limit(async () => {
        let thread;
        try {
          thread = await gmail.getThread(gmailThreadId, {
            format: "metadata",
            metadataHeaders: METADATA_HEADERS,
          });
        } catch (error) {
          if (error instanceof GmailApiError && error.kind === "NOT_FOUND") {
            if (await removeThread(deps.db, userId, gmailThreadId)) counts.removed++; // D20
            return;
          }
          throw error;
        }
        const result = await saveThread(deps.db, userId, userEmail, thread, {
          hasParts: false,
          now: deps.now(),
        });
        if (!result.saved) {
          if (await removeThread(deps.db, userId, gmailThreadId)) counts.removed++; // D20
          return;
        }
        counts.saved++;
        if (result.needsAnalysis) {
          await deps.queueThread({ userId, threadId: result.threadId });
          counts.queued++;
        }
      }),
    ),
  );
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) throw failed.reason;

  return {
    status: "done",
    changed: all.size,
    ...counts,
    ignored: all.size - relevant.length,
    historyId: latest,
  };
}
