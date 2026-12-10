// The values the Settings screen starts from (task 10.1).

import { getDb } from "@/server/db";

export type SettingsView = {
  showNeedsReply: boolean;
  showNeedsAction: boolean;
  showDeadlines: boolean;
  showGoodToKnow: boolean;
  showNewsletters: boolean;
  syncFrequency: "EVERY_15_MIN" | "HOURLY" | "TWICE_DAILY";
  dailySummaryTime: string;
  aiLanguage: "PT_BR" | "EN" | "ES";
  timeZone: string;
  tiltNotes: boolean;
};

/** Same defaults as the schema, for an account whose row is missing. */
export const DEFAULT_SETTINGS: SettingsView = {
  showNeedsReply: true,
  showNeedsAction: true,
  showDeadlines: true,
  showGoodToKnow: true,
  showNewsletters: false,
  syncFrequency: "HOURLY",
  dailySummaryTime: "08:00",
  aiLanguage: "PT_BR",
  timeZone: "America/Sao_Paulo",
  tiltNotes: true,
};

export async function getSettingsView(userId: string, db = getDb()): Promise<SettingsView> {
  const row = await db.settings.findUnique({
    where: { userId },
    select: {
      showNeedsReply: true,
      showNeedsAction: true,
      showDeadlines: true,
      showGoodToKnow: true,
      showNewsletters: true,
      syncFrequency: true,
      dailySummaryTime: true,
      aiLanguage: true,
      timeZone: true,
      tiltNotes: true,
    },
  });
  return row ?? DEFAULT_SETTINGS;
}
