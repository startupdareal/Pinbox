// Gmail calls, errors and quota units per user-minute, for the admin area's operations
// panel (PRD 0006 req. 20, D146). Counted in memory by the Gmail client and written to
// GmailApiMinute after each job, and at most a minute later in any process.
// Counts only: never a URL, a message id or anything from the mailbox.

import type { PrismaClient } from "@/generated/prisma/client";

type Counts = { calls: number; errors: number; units: number };

/** Waiting counts, by user and minute start (ms). */
const pending = new Map<string, Map<number, Counts>>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** The timed flush; by default the app's database. Errors only log: the counts wait. */
const defaultFlush = async () => {
  const [{ getDb }, { log }] = await Promise.all([import("../db"), import("../log")]);
  await flushGmailUsage(getDb()).catch((error: unknown) =>
    log.warn("could not save gmail usage", { module: "gmail-usage", err: error }),
  );
};
let flushLater: (() => Promise<void>) | null = defaultFlush;

export const FLUSH_AFTER_MS = 60_000;

const minuteStart = (at: Date) => Math.floor(at.getTime() / 60_000) * 60_000;

/** Called for every attempt the client sends, retries included. */
export function countGmailCall(userId: string, units: number, ok: boolean, at = new Date()): void {
  const minutes = pending.get(userId) ?? new Map<number, Counts>();
  pending.set(userId, minutes);
  const key = minuteStart(at);
  const counts = minutes.get(key) ?? { calls: 0, errors: 0, units: 0 };
  counts.calls += 1;
  counts.units += units;
  if (!ok) counts.errors += 1;
  minutes.set(key, counts);
  if (!timer && flushLater) {
    const flush = flushLater;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, FLUSH_AFTER_MS);
    timer.unref?.();
  }
}

function keep(userId: string, key: number, counts: Counts) {
  const minutes = pending.get(userId) ?? new Map<number, Counts>();
  const old = minutes.get(key);
  minutes.set(
    key,
    old
      ? {
          calls: old.calls + counts.calls,
          errors: old.errors + counts.errors,
          units: old.units + counts.units,
        }
      : counts,
  );
  pending.set(userId, minutes);
}

/**
 * Adds the waiting counts to GmailApiMinute. Counts that fail to save wait for the next
 * flush (and the first error is thrown after the rest are written).
 */
export async function flushGmailUsage(db: Pick<PrismaClient, "gmailApiMinute">): Promise<void> {
  if (pending.size === 0) return;
  const batch = [...pending.entries()];
  pending.clear();
  let failure: unknown = null;
  for (const [userId, minutes] of batch) {
    for (const [key, counts] of minutes) {
      const minute = new Date(key);
      try {
        await db.gmailApiMinute.upsert({
          where: { userId_minute: { userId, minute } },
          create: { userId, minute, ...counts },
          update: {
            calls: { increment: counts.calls },
            errors: { increment: counts.errors },
            units: { increment: counts.units },
          },
        });
      } catch (error) {
        // A deleted user's counts (foreign key) are dropped.
        if ((error as { code?: string }).code === "P2003") continue;
        keep(userId, key, counts);
        failure ??= error;
      }
    }
  }
  if (failure) throw failure;
}

/** For tests: clears the counts; `timedFlush` replaces the minute-later flush (null: none). */
export function resetGmailUsage(timedFlush: (() => Promise<void>) | null = null): void {
  pending.clear();
  if (timer) clearTimeout(timer);
  timer = null;
  flushLater = timedFlush;
}

/** For tests: what is waiting. */
export function pendingGmailUsage(): { userId: string; minute: Date; counts: Counts }[] {
  return [...pending.entries()].flatMap(([userId, minutes]) =>
    [...minutes.entries()].map(([key, counts]) => ({ userId, minute: new Date(key), counts })),
  );
}
