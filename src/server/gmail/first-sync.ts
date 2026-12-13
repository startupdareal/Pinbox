import type { PrismaClient } from "@/generated/prisma/client";
import { GoogleReconnectRequired, GoogleTokenError } from "../auth/google-tokens";
import { getDb } from "../db";
import { enqueue } from "../jobs/queue";
import { scheduleUserJobs } from "../jobs/schedules";
import { log as rootLog, type Logger } from "../log";
import { createGmailClient, createLimiter, GmailApiError, type GmailClient } from "./client";
import { saveThread } from "./save-thread";

// Runs in the worker (plain Node), so no "server-only" import here or in what it uses.
//
// The first import after sign-in (PRD req. 9, task 4.4): every thread matching the D10
// query, saved as metadata, each queued for analysis as soon as it's saved so notes start
// appearing while the import runs (D18).
//
// Safe to run again (a retry, or a second sign-in): saving is idempotent, and threads
// whose note is up to date aren't queued again.

/** D4: how far back the first sync looks. */
export const FIRST_SYNC_DAYS = 30;
/** D10: which threads to import. */
export const FIRST_SYNC_QUERY = `newer_than:${FIRST_SYNC_DAYS}d -in:spam -in:trash -in:chats`;
const PAGE_SIZE = 100;
/** The headers MessageMeta needs. */
export const METADATA_HEADERS = [
  "From",
  "To",
  "Cc",
  "Subject",
  "Date",
  // Out-of-office replies and bounces (PRD 0005 req. 21): read into two flags, never stored.
  "Auto-Submitted",
  "X-Autoreply",
  "X-Autorespond",
  "Precedence",
  "Content-Type",
] as const;
/** Threads fetched and saved at once. Matches the Gmail client's own limit. */
const THREAD_CONCURRENCY = 4;

export type FirstSyncDeps = {
  db: Pick<PrismaClient, "googleAccount" | "$transaction">;
  gmail: (userId: string) => Pick<GmailClient, "getProfile" | "listThreads" | "getThread">;
  queueThread: (payload: { userId: string; threadId: string }) => Promise<unknown>;
  /** Starts the user's schedules (sync, note lifecycle) once the first import is done. */
  scheduleSync: (userId: string) => Promise<unknown>;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): FirstSyncDeps {
  return {
    db: getDb(),
    gmail: (userId) => createGmailClient(userId),
    queueThread: (payload) => enqueue("processThread", payload),
    scheduleSync: (userId) => scheduleUserJobs(userId),
    now: () => new Date(),
    log: rootLog.child({ job: "gmail-first-sync" }),
  };
}

export type FirstSyncResult =
  | { status: "done"; saved: number; queued: number; skipped: number; pages: number }
  | {
      status: "skipped";
      reason: "no_account" | "not_active" | "already_done" | "needs_reconnect" | "gmail_refused";
    };

/** A short, machine-readable reason for GoogleAccount.lastSyncError. Never content. */
export function syncErrorCode(error: unknown): string {
  if (error instanceof GoogleReconnectRequired) return "needs_reconnect";
  if (error instanceof GoogleTokenError) return "google_token_unavailable";
  if (error instanceof GmailApiError) {
    const base = `gmail_${error.kind.toLowerCase()}`;
    return error.reason ? `${base}:${error.reason}` : base;
  }
  return "internal";
}

/** FORBIDDEN and BAD_REQUEST won't change on a retry; everything else might. */
export function shouldRetry(error: GmailApiError): boolean {
  return error.kind !== "FORBIDDEN" && error.kind !== "BAD_REQUEST";
}

export async function runFirstSync(
  userId: string,
  deps: FirstSyncDeps = defaultDeps(),
): Promise<FirstSyncResult> {
  const log = deps.log.child({ userId });
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: { status: true, firstSyncCompletedAt: true },
  });
  if (!account) return { status: "skipped", reason: "no_account" };
  if (account.status !== "ACTIVE") return { status: "skipped", reason: "not_active" };
  if (account.firstSyncCompletedAt) return { status: "skipped", reason: "already_done" };

  const started = deps.now();
  await deps.db.googleAccount.update({
    where: { userId },
    data: { syncState: "FIRST_SYNC", firstSyncStartedAt: started, lastSyncError: null },
  });

  try {
    const result = await importRecentThreads(userId, deps, log);
    await deps.db.googleAccount.update({
      where: { userId },
      data: {
        syncState: "IDLE",
        historyId: result.historyId,
        firstSyncCompletedAt: deps.now(),
        lastSyncedAt: deps.now(),
        lastSyncError: null,
      },
    });
    const counts = {
      saved: result.saved,
      queued: result.queued,
      skipped: result.skipped,
      pages: result.pages,
    };
    log.info("first sync done", { ...counts, ms: deps.now().getTime() - started.getTime() });
    try {
      await deps.scheduleSync(userId);
    } catch (error) {
      // The import itself is done. The worker re-checks every schedule when it starts.
      log.error("could not schedule ongoing sync", { err: error });
    }
    return { status: "done", ...counts };
  } catch (error) {
    const errorCode = syncErrorCode(error);
    await deps.db.googleAccount.update({
      where: { userId },
      // When it happened, for the admin drawer (PRD 0006 req. 28, D153).
      data: { syncState: "ERROR", lastSyncError: errorCode, lastSyncErrorAt: deps.now() },
    });
    if (error instanceof GoogleReconnectRequired) {
      // The account is already marked; retrying can't help until the user signs in again.
      log.warn("first sync stopped: Google account needs reconnecting", { reason: error.reason });
      return { status: "skipped", reason: "needs_reconnect" };
    }
    // Not named `code`: the logger hides fields with that name (OAuth codes).
    log.error("first sync failed", { errorCode, err: error });
    if (error instanceof GmailApiError && !shouldRetry(error)) {
      // Our request or the account's setup is wrong (e.g. the Gmail API is off in the
      // Cloud project): retrying the same request can't succeed. Signing in again does.
      return { status: "skipped", reason: "gmail_refused" };
    }
    throw error; // pg-boss retries with backoff (jobs.firstSync.defaults)
  }
}

export type ImportDeps = Pick<FirstSyncDeps, "db" | "gmail" | "queueThread" | "now">;

/**
 * Imports every thread matching FIRST_SYNC_QUERY. Used by the first sync and, when Gmail
 * no longer has the saved historyId, by ongoing sync (D12). Returns the mailbox's
 * historyId from before the listing.
 */
export async function importRecentThreads(userId: string, deps: ImportDeps, log: Logger) {
  const gmail = deps.gmail(userId);
  // The mailbox's historyId *before* listing: ongoing sync (4.5) starts from here, so
  // anything that changes during the import is picked up again later. Saving is
  // idempotent, so seeing a change twice is harmless.
  const profile = await gmail.getProfile();
  const limit = createLimiter(THREAD_CONCURRENCY);
  let saved = 0;
  let queued = 0;
  let skipped = 0;
  let pages = 0;
  let pageToken: string | undefined;

  do {
    const page = await gmail.listThreads({
      q: FIRST_SYNC_QUERY,
      maxResults: PAGE_SIZE,
      pageToken,
    });
    pages++;
    const results = await Promise.allSettled(
      page.threads.map(({ id }) =>
        limit(async () => {
          let thread;
          try {
            // Headers only: a "full" fetch costs ~5x the quota (quota.ts) and the bodies
            // aren't needed until processing (5.3), which fetches them anyway.
            thread = await gmail.getThread(id, {
              format: "metadata",
              metadataHeaders: METADATA_HEADERS,
            });
          } catch (error) {
            // Deleted between listing and fetching: nothing to import.
            if (error instanceof GmailApiError && error.kind === "NOT_FOUND") {
              skipped++;
              return;
            }
            throw error;
          }
          const result = await saveThread(deps.db, userId, profile.emailAddress, thread, {
            hasParts: false,
            now: deps.now(),
          });
          if (!result.saved) {
            skipped++;
            return;
          }
          saved++;
          if (result.needsAnalysis) {
            await deps.queueThread({ userId, threadId: result.threadId });
            queued++;
          }
        }),
      ),
    );
    // Wait for every thread of the page before failing, so nothing keeps running after
    // the job is marked as failed.
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) throw failed.reason;
    log.debug("first sync page", { pages, saved, queued, skipped });
    pageToken = page.nextPageToken;
  } while (pageToken);

  return { saved, queued, skipped, pages, historyId: BigInt(profile.historyId) };
}
