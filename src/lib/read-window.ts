// The reading window (PRD 0002 §4.2, req. 5–9): how many days of email Pinbox reads.
// Saved per user in Settings.readWindowDays; the board can look at another one for a while
// with ?dias= (D37).

/** The allowed values, widest first, as the controls list them. */
export const READ_WINDOW_DAYS = [30, 15, 7, 3, 1] as const;
export type ReadWindowDays = (typeof READ_WINDOW_DAYS)[number];

/** D28: 7 days for new and existing users. */
export const DEFAULT_READ_WINDOW_DAYS: ReadWindowDays = 7;

export function isReadWindowDays(value: unknown): value is ReadWindowDays {
  return READ_WINDOW_DAYS.includes(value as ReadWindowDays);
}

/** Settings › "Ler e-mails dos últimos" (req. 6): "Últimos 30 dias" … "Último dia". */
export function readWindowLongLabel(days: ReadWindowDays): string {
  return days === 1 ? "Último dia" : `Últimos ${days} dias`;
}

/** The board's compact control (req. 7): "30 dias" … "1 dia". */
export function readWindowShortLabel(days: ReadWindowDays): string {
  return days === 1 ? "1 dia" : `${days} dias`;
}

/** The help text under the Settings control (req. 6). */
export function readWindowHelp(days: ReadWindowDays): string {
  const today = days === 1 ? "último dia" : `últimos ${days} dias`;
  return `O quadro, o resumo do dia, os contatos e os quadros personalizados mostram só e-mails desse período. Hoje: ${today}.`;
}

/**
 * The board's `?dias=` (req. 7, D37). Anything but one allowed value (missing, "14",
 * "7abc", repeated) means "use the saved setting": null.
 */
export function parseReadWindowParam(value: string | string[] | undefined): ReadWindowDays | null {
  if (typeof value !== "string" || !/^\d{1,2}$/.test(value)) return null;
  const days = Number(value);
  return isReadWindowDays(days) ? days : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Threads whose last message is before this are outside a `days`-day window. */
export function readWindowStart(now: Date, days: ReadWindowDays): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
