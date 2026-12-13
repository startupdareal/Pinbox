// Deleting a whole account, from the admin area (PRD 0006 req. 31, D130). Pinbox had no
// account deletion, so this reuses "Desconectar Gmail"'s steps (disconnect.ts) and then
// removes the user row, which takes everything else with it by cascade: sessions, the
// Google account, the AI connection, settings, threads, notes, contacts, the Agenda,
// statistics and follow-ups. Funnel events lose their user (they stay as anonymous counts).
// Kept: the Google grant's hash, marked deleted (the user cap counts every grant), and the
// admin log. Staff accounts are refused: remove them from the staff with the CLI first.

import type { PrismaClient } from "@/generated/prisma/client";
import { hashGoogleSub } from "../funnel/server-events";
import { unscheduleUserJobs } from "../jobs/schedules";
import { cancelQueuedJobs, readToken, revoke, type DisconnectDeps } from "./disconnect";

export type DeleteAccountDeps = Omit<DisconnectDeps, "db"> & {
  db: DisconnectDeps["db"] & Pick<PrismaClient, "user">;
  now?: () => Date;
};

export type DeleteAccountResult =
  | { ok: true; revoked: boolean; cancelledJobs: number }
  | { ok: false; reason: "not_found" | "staff" };

export async function deleteAccount(
  deps: DeleteAccountDeps,
  userId: string,
): Promise<DeleteAccountResult> {
  const now = deps.now ?? (() => new Date());
  const user = await deps.db.user.findUnique({
    where: { id: userId },
    select: {
      staffMember: { select: { role: true } },
      googleAccount: { select: { refreshTokenEnc: true, accessTokenEnc: true, googleSub: true } },
    },
  });
  if (!user) return { ok: false, reason: "not_found" };
  if (user.staffMember) return { ok: false, reason: "staff" };

  const account = user.googleAccount;
  let revoked = true;
  if (account) {
    const token =
      (await readToken(deps, userId, account.refreshTokenEnc, "refresh")) ??
      (await readToken(deps, userId, account.accessTokenEnc, "access"));
    // Drop the tokens first, so a sync that is running stops at its next token read.
    await deps.db.googleAccount.update({
      where: { userId },
      data: {
        status: "DISCONNECTED",
        statusChangedAt: now(),
        refreshTokenEnc: null,
        accessTokenEnc: null,
        accessTokenExpiresAt: null,
      },
    });
    await deps.db.googleGrant.updateMany({
      where: { subHash: hashGoogleSub(deps.grantKey, account.googleSub) },
      data: { deletedAt: now() },
    });
    if (token) revoked = await revoke(deps, userId, token);
  }

  await unscheduleUserJobs(userId, { db: deps.db, boss: deps.boss });
  const cancelledJobs = await cancelQueuedJobs(deps, userId);

  // One statement: the row and, by cascade, everything that belongs to it.
  await deps.db.user.delete({ where: { id: userId } });
  deps.log.info("account deleted", { userId, revoked, cancelledJobs });
  return { ok: true, revoked, cancelledJobs };
}
