import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SyncStatusData } from "@/lib/sync-status";

/**
 * A sync job gives up after 30 min (jobs.*.defaults.expireInSeconds). A "running" state
 * older than this was left by a job that died (worker stopped mid-sync): don't show
 * "Sincronizando…" forever.
 */
export const STALE_RUNNING_MS = 35 * 60 * 1000;
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

/** What the sync status line needs (task 4.7). No tokens, no email content. */
export async function loadSyncStatus(
  db: Pick<PrismaClient, "googleAccount" | "settings">,
  userId: string,
  now: Date = new Date(),
): Promise<SyncStatusData> {
  const [account, settings] = await Promise.all([
    db.googleAccount.findUnique({
      where: { userId },
      select: {
        status: true,
        syncState: true,
        firstSyncCompletedAt: true,
        lastSyncedAt: true,
        lastSyncError: true,
        updatedAt: true,
      },
    }),
    db.settings.findUnique({ where: { userId }, select: { timeZone: true } }),
  ]);
  const timeZone = settings?.timeZone ?? DEFAULT_TIME_ZONE;
  if (!account) {
    return {
      account: "NONE",
      syncState: "IDLE",
      firstSyncDone: false,
      lastSyncedAt: null,
      lastSyncError: null,
      timeZone,
    };
  }
  const running = account.syncState === "FIRST_SYNC" || account.syncState === "SYNCING";
  const stale = running && now.getTime() - account.updatedAt.getTime() > STALE_RUNNING_MS;
  return {
    account: account.status,
    syncState: stale ? "IDLE" : account.syncState,
    firstSyncDone: account.firstSyncCompletedAt !== null,
    lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
    lastSyncError: account.lastSyncError,
    timeZone,
  };
}
