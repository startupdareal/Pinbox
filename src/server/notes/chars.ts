// The character counts behind "time saved" (PRD 0002 req. 31, 52). Counted in Unicode code
// points, the same as Postgres char_length(), so the backfill (SQL) and process-thread (JS)
// agree.

/** Length in characters (code points), not UTF-16 units: "é" and "😀" count 1. */
export function charCount(text: string | null | undefined): number {
  if (!text) return 0;
  return Array.from(text).length;
}

/** cardChars: what the user reads on the card instead of the thread (title + summary + task). */
export function cardChars(note: { title: string; summary: string; task?: string | null }): number {
  return charCount(note.title) + charCount(note.summary) + charCount(note.task);
}
