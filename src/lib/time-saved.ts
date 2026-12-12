// Time saved (PRD 0002 §4.6, req. 28–35): how much reading the cards spared the user. One
// pure calculation, used by the resolve snackbar and by Stats, so both always agree.
//
//   savedMinutes(note) = max(0, threadChars − cardChars) ÷ READING_CPM
//   period            = Σ savedMinutes(non-skipped notes created in it)
//                       + skippedCount × TRIAGE_SECONDS ÷ 60
//
// Notes count by the day they were created (when the AI analysed the thread), in the
// user's time zone, whatever their status: every generated post-it saved its reading time
// when it was made, open, resolved or rejected (req. 35: the user read the card instead of
// the thread). The resolve snackbar only shows that note's share; resolving adds nothing.
// Failed (fallback) notes count 0: their threadChars is 0.

import type { NoteCategory } from "@/generated/prisma/enums";
import { addDays, daysBetween, localDay, mondayOf } from "./local-day";

/** Characters per minute: silent reading speed in Portuguese (IReST). */
export const READING_CPM = 1166;
/** Seconds to look at a skipped email's subject and decide it doesn't matter. */
export const TRIAGE_SECONDS = 6;

/** The pie's slices, in their fixed order (req. 25): triage, then the four categories. */
export const TIME_SAVED_SOURCES = [
  "TRIAGE",
  "NEEDS_REPLY",
  "NEEDS_ACTION",
  "DEADLINE",
  "GOOD_TO_KNOW",
] as const;
export type TimeSavedSource = (typeof TIME_SAVED_SOURCES)[number];

export type CharCounts = { threadChars: number; cardChars: number };

/** Minutes one post-it saved (req. 33). */
export function savedMinutes({ threadChars, cardChars }: CharCounts): number {
  return Math.max(0, threadChars - cardChars) / READING_CPM;
}

export type TimeSavedNote = CharCounts & {
  /** When the AI analysed the thread: the note's creation time. */
  createdAt: Date;
  /** What the AI decided (D42); SKIPPED counts as triage. */
  category: NoteCategory;
};

export type TimeSavedBucket = {
  /** The bucket's first day, "YYYY-MM-DD" (a Monday for weeks). */
  start: string;
  minutes: number;
};

export type TimeSavedSummary = {
  totalMinutes: number;
  bySource: Record<TimeSavedSource, number>;
  /** One per day (or week) from the first to the last day of the period, empty ones too. */
  buckets: TimeSavedBucket[];
  /** Non-skipped notes in the period ("Viraram post-it"). */
  postIts: number;
  skipped: number;
  /** Σ max(0, threadChars − cardChars) over the post-its ("Caracteres que você não leu"). */
  charsNotRead: number;
};

/**
 * Notes already added up by local day and category, as the Stats query returns them
 * (Tech. §7: SQL aggregates, not every note). `charsNotRead` is Σ max(0, threadChars −
 * cardChars) over the group, so its minutes are exactly the sum of each note's.
 */
export type TimeSavedGroup = {
  /** The local day the notes were created, "YYYY-MM-DD". */
  day: string;
  category: NoteCategory;
  count: number;
  charsNotRead: number;
};

export type TimeSavedPeriod = { from: string; to: string; bucket: "day" | "week" };

/**
 * Everything Stats needs about time saved, for the notes created from `from` to `to`
 * (local days, both included) in `timeZone`.
 */
export function computeTimeSaved(
  notes: readonly TimeSavedNote[],
  period: TimeSavedPeriod & { timeZone: string },
): TimeSavedSummary {
  return summarizeTimeSaved(
    notes.map((note) => ({
      day: localDay(note.createdAt, period.timeZone),
      category: note.category,
      count: 1,
      charsNotRead: Math.max(0, note.threadChars - note.cardChars),
    })),
    period,
  );
}

/** The one calculation (req. 32–33), over notes grouped by day and category. */
export function summarizeTimeSaved(
  groups: readonly TimeSavedGroup[],
  period: TimeSavedPeriod,
): TimeSavedSummary {
  const bySource = Object.fromEntries(TIME_SAVED_SOURCES.map((s) => [s, 0])) as Record<
    TimeSavedSource,
    number
  >;
  const keyOf = (day: string) => (period.bucket === "week" ? mondayOf(day) : day);
  const step = period.bucket === "week" ? 7 : 1;
  const buckets = new Map<string, number>();
  const first = keyOf(period.from);
  const last = keyOf(period.to);
  for (let day = first; daysBetween(day, last) >= 0; day = addDays(day, step)) {
    buckets.set(day, 0);
  }

  let postIts = 0;
  let skipped = 0;
  let charsNotRead = 0;
  for (const group of groups) {
    if (group.day < period.from || group.day > period.to) continue;
    let minutes: number;
    if (group.category === "SKIPPED") {
      skipped += group.count;
      minutes = (group.count * TRIAGE_SECONDS) / 60;
      bySource.TRIAGE += minutes;
    } else {
      postIts += group.count;
      minutes = savedMinutes({ threadChars: group.charsNotRead, cardChars: 0 });
      charsNotRead += group.charsNotRead;
      bySource[group.category] += minutes;
    }
    const key = keyOf(group.day);
    buckets.set(key, (buckets.get(key) ?? 0) + minutes);
  }

  const totalMinutes = TIME_SAVED_SOURCES.reduce((sum, source) => sum + bySource[source], 0);
  return {
    totalMinutes,
    bySource,
    buckets: [...buckets].map(([start, minutes]) => ({ start, minutes })),
    postIts,
    skipped,
    charsNotRead,
  };
}

// ─── Formatting (pt-BR) ─────────────────────────────────────────────────────

const LOCALE = "pt-BR";

/**
 * The snackbar's {tempo} (req. 14): "45 s" under a minute, else "6 min 1 s", dropping
 * " 0 s" ("6 min").
 */
export function formatSavedTime(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m} min` : `${m} min ${s} s`;
}

/** The Stats tile (req. 23): "4h 52min", "52 min" under an hour, "3h" on the hour. */
export function formatSavedTotal(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}min`;
}

/** Large counts (req. 23, 27): "950", "231 mil", "1,2 mi". */
export function formatCompactCount(value: number): string {
  const n = Math.round(value);
  if (n < 1000) return new Intl.NumberFormat(LOCALE).format(n);
  if (n < 999_500) return `${Math.round(n / 1000)} mil`;
  const millions = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(n / 1e6);
  return `${millions} mi`;
}

/** Character counts in the snackbar's second line: "7.200". */
export function formatChars(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(Math.round(value));
}

/** The resolve snackbar's two lines (req. 14), or one when nothing was measured (D36). */
export function resolvedSnackbar(note: CharCounts): { title: string; detail: string | null } {
  if (note.threadChars <= 0) {
    return { title: "Resolvido! Movido para Resolvidos.", detail: null };
  }
  return {
    title: `Resolvido! Você economizou ${formatSavedTime(savedMinutes(note))} com este post-it.`,
    detail: `${formatChars(note.threadChars)} caracteres da conversa viraram um card de ${formatChars(note.cardChars)}. Movido para Resolvidos.`,
  };
}
