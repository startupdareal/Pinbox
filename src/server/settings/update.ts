// Saves one Settings change (task 10.1). The action checks the session; this checks the
// input, so nothing but known fields with allowed values reaches the database. A change to
// a "O que vira post-it" switch moves the user's existing notes too (D13, 10.3).

import type { PrismaClient } from "@/generated/prisma/client";
import { settingsPatchSchema, type SettingsPatch } from "@/lib/settings";
import { CATEGORY_SWITCH_KEYS } from "../analysis/board-category";
import { applyCategorySwitches } from "../notes/apply-switches";

export type UpdateSettingsResult =
  { ok: true; patch: SettingsPatch; movedNotes: number } | { ok: false; reason: "invalid" };

export async function updateSettings(
  db: Pick<PrismaClient, "settings" | "note" | "$transaction">,
  userId: string,
  input: unknown,
): Promise<UpdateSettingsResult> {
  const parsed = settingsPatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const patch = parsed.data;
  // Every user gets a row at sign-up; upsert covers an account made before that.
  // A zone chosen here is final: the browser's never replaces it (10.5).
  const data = patch.timeZone ? { ...patch, timeZoneSetAt: new Date() } : patch;
  await db.settings.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  const switchChanged = CATEGORY_SWITCH_KEYS.some((key) => key in patch);
  const movedNotes = switchChanged ? await applyCategorySwitches(db, userId) : 0;
  return { ok: true, patch, movedNotes };
}
