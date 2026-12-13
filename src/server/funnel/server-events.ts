// The funnel events the server writes (PRD 0006 req. 6; D131, D133, D134), and the Google
// grant behind the user cap. All best effort: none of them may stop a sign-in or a page.

import { createHmac } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { FunnelEventName } from "@/generated/prisma/enums";
import type { Env } from "@/env";

type Db = Pick<PrismaClient, "funnelEvent" | "googleGrant">;

/** Only a CONSENT_GRANTED this recent can take a tab's session id (D133). */
export const LINK_WINDOW_MS = 60 * 60_000;

/** The key for the Google account hashes: GOOGLE_GRANT_SALT, or one derived from ENCRYPTION_KEY. */
export function grantKey(env: Pick<Env, "GOOGLE_GRANT_SALT" | "ENCRYPTION_KEY">): Buffer {
  if (env.GOOGLE_GRANT_SALT) return Buffer.from(env.GOOGLE_GRANT_SALT, "utf8");
  return createHmac("sha256", Buffer.from(env.ENCRYPTION_KEY, "base64"))
    .update("pinbox-google-grant-v1")
    .digest();
}

/** HMAC-SHA256 of a Google `sub`, hex (D131). */
export function hashGoogleSub(key: Buffer, sub: string): string {
  return createHmac("sha256", key).update(sub).digest("hex");
}

/** Writes a once-per-user event; a second call is a no-op (partial unique index). */
export async function recordOnce(
  db: Pick<PrismaClient, "funnelEvent">,
  userId: string,
  name: Extract<FunnelEventName, "CONSENT_GRANTED" | "AI_CONNECTED" | "FIRST_BOARD_SEEN">,
  at = new Date(),
): Promise<boolean> {
  const { count } = await db.funnelEvent.createMany({
    data: [{ userId, name, at }],
    skipDuplicates: true,
  });
  return count > 0;
}

/**
 * A successful Google sign-in with Gmail access (the Auth.js signIn event): the grant for
 * the cap (kept forever, even after the account is deleted) and CONSENT_GRANTED, once.
 */
export async function recordGoogleConsent(
  db: Db,
  key: Buffer,
  userId: string,
  googleSub: string,
  at = new Date(),
): Promise<void> {
  await db.googleGrant.createMany({
    data: [{ subHash: hashGoogleSub(key, googleSub), firstGrantedAt: at }],
    skipDuplicates: true,
  });
  await recordOnce(db, userId, "CONSENT_GRANTED", at);
}

/** D133: puts the tab's session id on the user's new CONSENT_GRANTED row, if it has none. */
export async function linkFunnelSession(
  db: Pick<PrismaClient, "funnelEvent">,
  userId: string,
  sessionId: string,
  now = new Date(),
): Promise<void> {
  await db.funnelEvent.updateMany({
    where: {
      userId,
      name: "CONSENT_GRANTED",
      sessionId: null,
      at: { gte: new Date(now.getTime() - LINK_WINDOW_MS) },
    },
    data: { sessionId },
  });
}

/** Users this process already wrote FIRST_BOARD_SEEN for, so most board loads write nothing. */
const boardSeen = new Set<string>();

/** For tests. */
export function resetFirstBoardMemory(): void {
  boardSeen.clear();
}

/** D134: the first board after the first import finished. Once per user. */
export async function recordFirstBoardSeen(
  db: Pick<PrismaClient, "funnelEvent">,
  userId: string,
  at = new Date(),
): Promise<void> {
  if (boardSeen.has(userId)) return;
  try {
    await recordOnce(db, userId, "FIRST_BOARD_SEEN", at);
    boardSeen.add(userId);
  } catch {
    // Best effort: the next board load tries again.
  }
}
