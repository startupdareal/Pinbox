// Recurring jobs, per user (pg-boss schedule key = userId), in the user's time zone:
//   - the ongoing Gmail sync (PRD req. 10) at the frequency chosen in Settings;
//   - the note lifecycle (PRD req. 29) once a day, just after midnight;
//   - the daily summary (PRD req. 23) at the time chosen in Settings.
// Started when the first sync finishes, changed when Settings change (10.1), and checked
// against the database whenever the worker starts.

import { createHash } from "node:crypto";
import type { PgBoss } from "pg-boss";
import type { PrismaClient, SyncFrequency } from "@/generated/prisma/client";
import { getDb } from "../db";
import { log } from "../log";
import { jobs } from "./definitions";
import { getBoss } from "./queue";

const scheduleLog = log.child({ module: "schedules" });
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

/**
 * A minute 0–59 from the user id, so users' syncs spread over the hour instead of all
 * starting at :00. The same user always gets the same minute.
 */
export function minuteFor(userId: string): number {
  return createHash("sha256").update(userId).digest().readUInt32BE(0) % 60;
}

/** The cron expression (in the user's time zone) for a sync frequency. */
export function syncCron(frequency: SyncFrequency, userId: string): string {
  const minute = minuteFor(userId);
  switch (frequency) {
    case "EVERY_15_MIN": {
      const first = minute % 15;
      return `${[0, 15, 30, 45].map((m) => first + m).join(",")} * * * *`;
    }
    case "HOURLY":
      return `${minute} * * * *`;
    case "TWICE_DAILY":
      // Before the earliest daily-summary times (07:00 and 18:00), so summaries are fresh.
      return `${minute} 6,17 * * *`;
  }
}

export type ScheduleDeps = {
  db: Pick<PrismaClient, "settings" | "googleAccount">;
  boss: Pick<PgBoss, "schedule" | "unschedule" | "getSchedules">;
};

async function defaultDeps(): Promise<ScheduleDeps> {
  return { db: getDb(), boss: await getBoss() };
}

/** Daily note lifecycle (4.6): just after the user's midnight, so deadlines roll over. */
export function lifecycleCron(userId: string): string {
  return `${minuteFor(userId) % 30} 0 * * *`;
}

/**
 * Daily summary (5.5) at the time chosen in Settings, "HH:MM" (PRD req. 23). An invalid
 * value falls back to the default, 08:00.
 */
export function summaryCron(dailySummaryTime: string | null | undefined): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(dailySummaryTime ?? "");
  const [hour, minute] = match ? [Number(match[1]), Number(match[2])] : [8, 0];
  return `${minute} ${hour} * * *`;
}

type UserJob = typeof jobs.historySync | typeof jobs.noteLifecycle | typeof jobs.dailySummary;
/** Every per-user schedule, so reconcile can find the ones to remove. */
const SCHEDULED_JOBS: UserJob[] = [jobs.historySync, jobs.noteLifecycle, jobs.dailySummary];

async function scheduleForUser(
  boss: ScheduleDeps["boss"],
  job: UserJob,
  cron: string,
  userId: string,
  timeZone: string | undefined,
) {
  const options = { ...job.defaults, key: userId, singletonKey: userId, missed: "once" as const };
  try {
    await boss.schedule(
      job.name,
      cron,
      { userId },
      { ...options, tz: timeZone ?? DEFAULT_TIME_ZONE },
    );
  } catch (error) {
    // A time zone pg-boss doesn't know: fall back to the default rather than not running.
    scheduleLog.warn("schedule with the default time zone", { userId, job: job.name, err: error });
    await boss.schedule(job.name, cron, { userId }, { ...options, tz: DEFAULT_TIME_ZONE });
  }
}

/** The admin clean-up's cron: 03:30 in São Paulo, when almost nobody is using Pinbox. */
export const ADMIN_CLEANUP_CRON = "30 3 * * *";

/** Creates or updates the admin area's daily clean-up (one schedule for the whole app). */
export async function scheduleAdminCleanup(boss: Pick<ScheduleDeps["boss"], "schedule">) {
  const job = jobs.adminCleanup;
  await boss.schedule(
    job.name,
    ADMIN_CLEANUP_CRON,
    {},
    { ...job.defaults, singletonKey: "admin-cleanup", missed: "once", tz: DEFAULT_TIME_ZONE },
  );
}

/** Creates or updates the user's sync schedule from their Settings. */
export async function scheduleHistorySync(userId: string, deps?: ScheduleDeps): Promise<string> {
  const { db, boss } = deps ?? (await defaultDeps());
  const settings = await db.settings.findUnique({
    where: { userId },
    select: { syncFrequency: true, timeZone: true },
  });
  const cron = syncCron(settings?.syncFrequency ?? "HOURLY", userId);
  await scheduleForUser(boss, jobs.historySync, cron, userId, settings?.timeZone);
  scheduleLog.info("sync scheduled", { userId, cron });
  return cron;
}

/**
 * Every recurring job for a user whose first sync is done: the sync, the daily note
 * lifecycle and the daily summary. Call again when a schedule setting changes (10.1).
 */
export async function scheduleUserJobs(userId: string, deps?: ScheduleDeps): Promise<void> {
  const resolved = deps ?? (await defaultDeps());
  await scheduleHistorySync(userId, resolved);
  const settings = await resolved.db.settings.findUnique({
    where: { userId },
    select: { timeZone: true, dailySummaryTime: true },
  });
  await scheduleForUser(
    resolved.boss,
    jobs.noteLifecycle,
    lifecycleCron(userId),
    userId,
    settings?.timeZone,
  );
  await scheduleForUser(
    resolved.boss,
    jobs.dailySummary,
    summaryCron(settings?.dailySummaryTime),
    userId,
    settings?.timeZone,
  );
}

/**
 * After a schedule setting changes in Settings (10.4): updates the user's schedules, but
 * only for an account that has them (active, first import done). Returns whether it did.
 */
export async function rescheduleUser(userId: string, deps?: ScheduleDeps): Promise<boolean> {
  const resolved = deps ?? (await defaultDeps());
  const account = await resolved.db.googleAccount.findUnique({
    where: { userId },
    select: { status: true, firstSyncCompletedAt: true },
  });
  if (account?.status !== "ACTIVE" || !account.firstSyncCompletedAt) return false;
  await scheduleUserJobs(userId, resolved);
  scheduleLog.info("schedules updated from settings", { userId });
  return true;
}

export async function unscheduleUserJobs(userId: string, deps?: ScheduleDeps): Promise<void> {
  const { boss } = deps ?? (await defaultDeps());
  for (const job of SCHEDULED_JOBS) await boss.unschedule(job.name, userId);
}

/**
 * Makes the schedules match the database: every active account whose first sync is done
 * has its schedules (with its current settings), and nobody else has any. Run when the
 * worker starts, so a schedule lost to a crash between "first sync done" and "scheduled"
 * comes back, and a disconnected account's stop.
 */
export async function reconcileSyncSchedules(deps?: ScheduleDeps) {
  const resolved = deps ?? (await defaultDeps());
  const accounts = await resolved.db.googleAccount.findMany({
    where: { status: "ACTIVE", firstSyncCompletedAt: { not: null } },
    select: { userId: true },
  });
  const wanted = new Set(accounts.map((a) => a.userId));
  for (const userId of wanted) await scheduleUserJobs(userId, resolved);

  let removed = 0;
  for (const job of SCHEDULED_JOBS) {
    for (const schedule of await resolved.boss.getSchedules(job.name)) {
      if (!wanted.has(schedule.key)) {
        await resolved.boss.unschedule(job.name, schedule.key);
        removed++;
      }
    }
  }
  scheduleLog.info("schedules reconciled", { users: wanted.size, removed });
  return { scheduled: wanted.size, removed };
}
