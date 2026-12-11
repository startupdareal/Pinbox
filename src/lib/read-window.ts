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
