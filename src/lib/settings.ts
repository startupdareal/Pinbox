// What a Settings change may contain (PRD §4.8, req. 55). Shared by the server action and
// the Settings screen, so both check the same rules.

import { z } from "zod";
import { DEFAULT_FOLLOW_UP_DAYS, FOLLOW_UP_DAYS, type FollowUpDays } from "./awaiting";
import { DEFAULT_READ_WINDOW_DAYS, READ_WINDOW_DAYS, type ReadWindowDays } from "./read-window";

/** "Resumo do dia pronto às" options. */
export const SUMMARY_TIMES = ["07:00", "08:00", "09:00", "18:00"] as const;

/** True for an IANA time zone this runtime knows, e.g. "America/Sao_Paulo". */
export function isTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** One autosave: any subset of the user's settings, at least one field. */
export const settingsPatchSchema = z
  .strictObject({
    showNeedsReply: z.boolean(),
    showNeedsAction: z.boolean(),
    showDeadlines: z.boolean(),
    showGoodToKnow: z.boolean(),
    showNewsletters: z.boolean(),
    showAwaitingReply: z.boolean(),
    followUpAfterBusinessDays: z.union(FOLLOW_UP_DAYS.map((days) => z.literal(days))),
    syncFrequency: z.enum(["EVERY_15_MIN", "HOURLY", "TWICE_DAILY"]),
    dailySummaryTime: z.enum(SUMMARY_TIMES),
    aiLanguage: z.enum(["PT_BR", "EN", "ES"]),
    timeZone: z.string().refine(isTimeZone),
    tiltNotes: z.boolean(),
    readWindowDays: z.union(READ_WINDOW_DAYS.map((days) => z.literal(days))),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0);

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

/** Fields the per-user schedules are built from (sync, lifecycle, daily summary). */
export const SCHEDULE_KEYS = ["syncFrequency", "dailySummaryTime", "timeZone"] as const;

/** True when saving this change must rebuild the user's schedules (10.4). */
export function touchesSchedule(patch: SettingsPatch): boolean {
  return SCHEDULE_KEYS.some((key) => key in patch);
}

/** Toast copy for autosave. */
export const settingsSavedMessage = "Salvo";
export const settingsErrorMessage = "Não foi possível salvar. Tente de novo.";

/** The values the Settings screen starts from (task 10.1). */
export type SettingsView = {
  showNeedsReply: boolean;
  showNeedsAction: boolean;
  showDeadlines: boolean;
  showGoodToKnow: boolean;
  showNewsletters: boolean;
  /** "Aguardando resposta" (PRD 0005 req. 3). */
  showAwaitingReply: boolean;
  followUpAfterBusinessDays: FollowUpDays;
  syncFrequency: "EVERY_15_MIN" | "HOURLY" | "TWICE_DAILY";
  dailySummaryTime: string;
  aiLanguage: "PT_BR" | "EN" | "ES";
  timeZone: string;
  tiltNotes: boolean;
  readWindowDays: ReadWindowDays;
};

/** Same defaults as the schema, for an account whose row is missing. */
export const DEFAULT_SETTINGS: SettingsView = {
  showNeedsReply: true,
  showNeedsAction: true,
  showDeadlines: true,
  showGoodToKnow: true,
  showNewsletters: false,
  showAwaitingReply: true,
  followUpAfterBusinessDays: DEFAULT_FOLLOW_UP_DAYS,
  syncFrequency: "HOURLY",
  dailySummaryTime: "08:00",
  aiLanguage: "PT_BR",
  timeZone: "America/Sao_Paulo",
  tiltNotes: true,
  readWindowDays: DEFAULT_READ_WINDOW_DAYS,
};
