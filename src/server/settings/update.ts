// Saves one Settings change (task 10.1). The action checks the session; this checks the
// input, so nothing but known fields with allowed values reaches the database. A change to
// a "O que vira post-it" switch moves the user's existing notes too (D13, 10.3). A wider
// reading window is reported, so the caller can queue the threads it brings in (PRD 0002
// req. 9).

import type { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_READ_WINDOW_DAYS } from "@/lib/read-window";
import { settingsPatchSchema, type SettingsPatch } from "@/lib/settings";
import { CATEGORY_SWITCH_KEYS } from "../analysis/board-category";
import { applyCategorySwitches } from "../notes/apply-switches";
import { recomputeDueDates } from "../awaiting/settings";

export type UpdateSettingsResult =
  | {
      ok: true;
      patch: SettingsPatch;
      movedNotes: number;
      /** The reading window got wider: PENDING threads may now be eligible for analysis. */
      widenedWindow: boolean;
      /** "Aguardando resposta" went from off to on: the caller queues D112's analyses. */
      awaitingSwitchedOn: boolean;
    }
  | { ok: false; reason: "invalid" };

export async function updateSettings(
  db: Pick<PrismaClient, "settings" | "note" | "followUp" | "thread" | "$transaction">,
  userId: string,
  input: unknown,
): Promise<UpdateSettingsResult> {
  const parsed = settingsPatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const patch = parsed.data;
  const before =
    patch.readWindowDays === undefined && patch.showAwaitingReply === undefined
      ? null
      : await db.settings.findUnique({
          where: { userId },
          select: { readWindowDays: true, showAwaitingReply: true },
        });
  // Every user gets a row at sign-up; upsert covers an account made before that.
  // A zone chosen here is final: the browser's never replaces it (10.5).
  const data = patch.timeZone ? { ...patch, timeZoneSetAt: new Date() } : patch;
  await db.settings.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  const switchChanged = CATEGORY_SWITCH_KEYS.some((key) => key in patch);
  const movedNotes = switchChanged ? await applyCategorySwitches(db, userId) : 0;
  const widenedWindow =
    patch.readWindowDays !== undefined &&
    patch.readWindowDays > (before?.readWindowDays ?? DEFAULT_READ_WINDOW_DAYS);
  // PRD 0005 req. 13, D105: a new wait (or zone) moves every open cycle's due date.
  if (patch.followUpAfterBusinessDays !== undefined || patch.timeZone !== undefined) {
    await recomputeDueDates(db, userId);
  }
  // Req. 34: switching off moves nothing (the queries hide the post-its, D13 exception).
  const awaitingSwitchedOn =
    patch.showAwaitingReply === true && before?.showAwaitingReply === false;
  return { ok: true, patch, movedNotes, widenedWindow, awaitingSwitchedOn };
}
