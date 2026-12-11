// Only recent conversations go to the AI (D25): those whose last message is from the
// last 7 days. Gmail still imports 30 days (D4) for contacts and search; older threads
// stay PENDING and are analysed if a new message brings them back into the window.

export const ANALYSIS_WINDOW_DAYS = 7;

/** Threads whose last message is before this aren't analysed. */
export function analysisCutoff(now: Date): Date {
  return new Date(now.getTime() - ANALYSIS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}
