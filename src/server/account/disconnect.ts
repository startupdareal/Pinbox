// "Desconectar Gmail" (PRD req. 51, D1; task 10.2):
// 1. mark the Google account DISCONNECTED and drop its tokens, so every sync stops at its
//    next token read (GoogleReconnectRequired);
// 2. revoke the token at Google, so Pinbox's access ends there too;
// 3. remove the user's schedules and cancel their queued jobs;
// 4. queue the D1 deletion: once now, and once more after any job that was already running
//    has finished or expired, in case it saved something after the first pass;
// 5. end every session of the user.
// Tokens are never logged.

import type { PgBoss } from "pg-boss";
import type { PrismaClient } from "@/generated/prisma/client";
import { DecryptionError, type SecretBox } from "../crypto/encryption";
import { tokenContext } from "../auth/adapter";
import { jobs, type JobName } from "../jobs/definitions";
import { hashGoogleSub } from "../funnel/server-events";
import { enqueue } from "../jobs/queue";
import { unscheduleUserJobs } from "../jobs/schedules";
import type { Logger } from "../log";

export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
/** The longest a running job can take (sync and board builds expire after 30 minutes). */
export const SECOND_PASS_DELAY_SECONDS = 35 * 60;
const REQUEST_TIMEOUT_MS = 10_000;

export type DisconnectDeps = {
  db: Pick<PrismaClient, "googleAccount" | "session" | "settings" | "googleGrant">;
  /** The key for GoogleGrant's hashes (funnel/server-events.ts). */
  grantKey: Buffer;
  box: SecretBox;
  boss: Pick<PgBoss, "send" | "unschedule" | "getSchedules" | "findJobs" | "cancel" | "schedule">;
  fetch: typeof fetch;
  log: Logger;
};

export type DisconnectResult =
  { ok: true; revoked: boolean; cancelledJobs: number } | { ok: false; reason: "not_connected" };

export async function readToken(
  deps: DisconnectDeps,
  userId: string,
  enc: string | null,
  kind: "refresh" | "access",
) {
  if (!enc) return null;
  try {
    return await deps.box.decrypt(enc, tokenContext[kind](userId));
  } catch (error) {
    if (!(error instanceof DecryptionError)) throw error;
    return null;
  }
}

/** Asks Google to revoke the grant. Revoking the refresh token ends the access token too. */
export async function revoke(
  deps: Pick<DisconnectDeps, "fetch" | "log">,
  userId: string,
  token: string,
): Promise<boolean> {
  try {
    const response = await deps.fetch(GOOGLE_REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    // 400 invalid_token: already revoked or expired at Google, which is what we want.
    if (response.ok || response.status === 400) return true;
    deps.log.warn("google token revoke failed", { userId, status: response.status });
    return false;
  } catch (error) {
    deps.log.warn("google token revoke failed", { userId, err: (error as Error).name });
    return false;
  }
}

/** Cancels the user's jobs that haven't started yet, in every queue but the deletion one. */
export async function cancelQueuedJobs(
  deps: Pick<DisconnectDeps, "boss">,
  userId: string,
): Promise<number> {
  let cancelled = 0;
  for (const [key, job] of Object.entries(jobs) as [JobName, (typeof jobs)[JobName]][]) {
    if (key === "deleteUserData") continue;
    const queued = await deps.boss.findJobs(job.name, { data: { userId }, queued: true });
    if (queued.length === 0) continue;
    await deps.boss.cancel(
      job.name,
      queued.map((found) => found.id),
    );
    cancelled += queued.length;
  }
  return cancelled;
}

export async function disconnectGmail(
  deps: DisconnectDeps,
  userId: string,
): Promise<DisconnectResult> {
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: { refreshTokenEnc: true, accessTokenEnc: true, googleSub: true },
  });
  if (!account) return { ok: false, reason: "not_connected" };

  // Read the tokens before they're dropped: one of them is needed to revoke.
  const token =
    (await readToken(deps, userId, account.refreshTokenEnc, "refresh")) ??
    (await readToken(deps, userId, account.accessTokenEnc, "access"));

  await deps.db.googleAccount.update({
    where: { userId },
    data: {
      status: "DISCONNECTED",
      statusChangedAt: new Date(),
      refreshTokenEnc: null,
      accessTokenEnc: null,
      accessTokenExpiresAt: null,
      // A later sign-in starts over with a fresh import.
      historyId: null,
      syncState: "IDLE",
      firstSyncStartedAt: null,
      firstSyncCompletedAt: null,
      lastSyncedAt: null,
      lastSyncError: null,
    },
  });

  // "Desconectaram o Gmail" in the admin area (PRD 0006 req. 17, D131): no personal data.
  await deps.db.googleGrant.updateMany({
    where: { subHash: hashGoogleSub(deps.grantKey, account.googleSub) },
    data: { disconnectedAt: new Date() },
  });

  const revoked = token ? await revoke(deps, userId, token) : true;
  await unscheduleUserJobs(userId, { db: deps.db, boss: deps.boss });
  const cancelledJobs = await cancelQueuedJobs(deps, userId);

  await enqueue("deleteUserData", { userId, pass: 1 }, deps.boss);
  await enqueue("deleteUserData", { userId, pass: 2 }, deps.boss, {
    startAfter: SECOND_PASS_DELAY_SECONDS,
  });

  await deps.db.session.deleteMany({ where: { userId } });
  deps.log.info("gmail disconnected", { userId, revoked, cancelledJobs });
  return { ok: true, revoked, cancelledJobs };
}
