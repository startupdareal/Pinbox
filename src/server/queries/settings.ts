// The values the Settings screen starts from (task 10.1).

import { DEFAULT_FOLLOW_UP_DAYS, isFollowUpDays } from "@/lib/awaiting";
import { DEFAULT_READ_WINDOW_DAYS, isReadWindowDays } from "@/lib/read-window";
import { DEFAULT_SETTINGS, type SettingsView } from "@/lib/settings";
import { getDb } from "@/server/db";

// The type and defaults live in lib/settings.ts, shared with the demo.
export { DEFAULT_SETTINGS, type SettingsView };

export async function getSettingsView(userId: string, db = getDb()): Promise<SettingsView> {
  const row = await db.settings.findUnique({
    where: { userId },
    select: {
      showNeedsReply: true,
      showNeedsAction: true,
      showDeadlines: true,
      showGoodToKnow: true,
      showNewsletters: true,
      showAwaitingReply: true,
      followUpAfterBusinessDays: true,
      syncFrequency: true,
      dailySummaryTime: true,
      aiLanguage: true,
      timeZone: true,
      tiltNotes: true,
      readWindowDays: true,
    },
  });
  if (!row) return DEFAULT_SETTINGS;
  // The database check allows only these values; anything else would be a bug, so fall back.
  const readWindowDays = isReadWindowDays(row.readWindowDays)
    ? row.readWindowDays
    : DEFAULT_READ_WINDOW_DAYS;
  const followUpAfterBusinessDays = isFollowUpDays(row.followUpAfterBusinessDays)
    ? row.followUpAfterBusinessDays
    : DEFAULT_FOLLOW_UP_DAYS;
  return { ...row, readWindowDays, followUpAfterBusinessDays };
}
