// "Já cobrei por outro canal" (PRD 0005 req. 15, 27; D96): the user followed up outside
// the email. One FollowUpNudge row (offChannel) at now, then the counts, `lastNudgeAt` and
// `dueAt` are recomputed from the rows. "DESFAZER" deletes that row and recomputes again.

import type { PrismaClient } from "@/generated/prisma/client";
import { FEATURE_LOCKED } from "@/lib/features";
import { featuresFor } from "../account/features";
import { DEFAULT_FOLLOW_UP_DAYS, isFollowUpDays } from "@/lib/awaiting";
import { UNDO_WINDOW_MS } from "../notes/feedback";
import { OPEN_CYCLE, recountCycle } from "./cycle";

type Db = Pick<PrismaClient, "followUp" | "settings" | "userFeature" | "$transaction">;

export type OffChannelResult =
  | { ok: true; nudgeId: string; businessDays: number }
  | { ok: false; reason: "not_found" }
  /** "Cobrança de resposta" is off for this user (PRD 0010 req. 12). */
  | { ok: false; error: typeof FEATURE_LOCKED };

async function waitSettings(db: Pick<PrismaClient, "settings">, userId: string) {
  const row = await db.settings.findUnique({
    where: { userId },
    select: { followUpAfterBusinessDays: true, timeZone: true },
  });
  const stored = row?.followUpAfterBusinessDays ?? DEFAULT_FOLLOW_UP_DAYS;
  return {
    days: isFollowUpDays(stored) ? stored : DEFAULT_FOLLOW_UP_DAYS,
    timeZone: row?.timeZone ?? "America/Sao_Paulo",
  };
}

export async function nudgeOffChannel(
  db: Db,
  userId: string,
  noteId: string,
  now: Date = new Date(),
): Promise<OffChannelResult> {
  // First thing (req. 12): nothing written. Its "DESFAZER" stays open: it only removes
  // the row this click just made.
  if (!(await featuresFor(db, userId)).followUpNudge) return { ok: false, error: FEATURE_LOCKED };
  const { days, timeZone } = await waitSettings(db, userId);
  return db.$transaction(async (tx) => {
    // Not after a bounce: the email never arrived, so there's nothing to follow up (req. 25).
    const cycle = await tx.followUp.findFirst({
      where: {
        userId,
        noteId,
        ...OPEN_CYCLE,
        outcome: "OPEN",
        note: { status: "OPEN", category: "AWAITING_REPLY" },
      },
      orderBy: { sentAt: "desc" },
      select: { id: true },
    });
    if (!cycle) return { ok: false, reason: "not_found" } as const;
    const nudge = await tx.followUpNudge.create({
      data: { followUpId: cycle.id, at: now, offChannel: true },
      select: { id: true },
    });
    await recountCycle(tx, cycle.id, days, timeZone);
    return { ok: true, nudgeId: nudge.id, businessDays: days } as const;
  });
}

export async function undoOffChannel(
  db: Db,
  userId: string,
  nudgeId: string,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; reason: "not_found" | "too_late" }> {
  const { days, timeZone } = await waitSettings(db, userId);
  return db.$transaction(async (tx) => {
    const nudge = await tx.followUpNudge.findFirst({
      where: { id: nudgeId, offChannel: true, followUp: { userId } },
      select: { id: true, at: true, followUpId: true },
    });
    if (!nudge) return { ok: false, reason: "not_found" } as const;
    if (now.getTime() - nudge.at.getTime() > UNDO_WINDOW_MS) {
      return { ok: false, reason: "too_late" } as const;
    }
    await tx.followUpNudge.delete({ where: { id: nudge.id } });
    await recountCycle(tx, nudge.followUpId, days, timeZone);
    return { ok: true } as const;
  });
}
