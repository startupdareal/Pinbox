// Time saved (PRD 0002 §4.6, req. 28–35): how much reading the cards spared the user. One
// pure calculation, used by the resolve snackbar and by Stats, so both always agree.
//
//   post-it   = max(0, threadChars − cardChars) ÷ READING_CPM
//   Ignorado  = threadChars ÷ READING_CPM   (the whole conversation: nothing read instead)
//   period    = Σ over the notes created in it
//
// An email the AI skipped counts the reading time of its conversation, by its characters,
// like a post-it but with no card to subtract: the user didn't open it (the owner's rule,
// 2026-12-12; until then a flat 6 s of triage).
//
// Notes count by the day they were created (when the AI analysed the thread), in the
// user's time zone, whatever their status: every generated post-it saved its reading time
// when it was made, open, resolved or rejected (req. 35: the user read the card instead of
// the thread). The resolve snackbar only shows that note's share; resolving adds nothing.
// Failed (fallback) notes and notes from before v2 (D35) count 0: their threadChars is 0.

import type { NoteCategory } from "@/generated/prisma/enums";
import { addDays, daysBetween, localDay, mondayOf } from "./local-day";

/** Characters per minute: silent reading speed in Portuguese (IReST). */
export const READING_CPM = 1166;
/** The pie's slices, in their fixed order (req. 25): Ignorados, then the four categories. */
export const TIME_SAVED_SOURCES = [
  "SKIPPED",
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

/**
 * Characters a note spared the user: the conversation minus the card for a post-it, the
 * whole conversation for an email the AI skipped. The Stats query computes the same in SQL.
 */
export function charsNotRead(
  category: NoteCategory,
  { threadChars, cardChars }: CharCounts,
): number {
  return category === "SKIPPED" ? Math.max(0, threadChars) : Math.max(0, threadChars - cardChars);
}

export type TimeSavedNote = CharCounts & {
  /** When the AI analysed the thread: the note's creation time. */
  createdAt: Date;
  /** What the AI decided (D42); SKIPPED is "Ignorados". */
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
  /** Σ charsNotRead over every note, Ignorados included ("Caracteres que você não leu"). */
  charsNotRead: number;
};

/**
 * Notes already added up by local day and category, as the Stats query returns them
 * (Tech. §7: SQL aggregates, not every note). `charsNotRead` is Σ charsNotRead(note) over
 * the group, so its minutes are exactly the sum of each note's.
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
      charsNotRead: charsNotRead(note.category, note),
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
    if (group.category === "SKIPPED") skipped += group.count;
    else postIts += group.count;
    const minutes = group.charsNotRead / READING_CPM;
    charsNotRead += group.charsNotRead;
    bySource[group.category] += minutes;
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

// ─── The v4 ledger (PRD 0004 §4.1) ──────────────────────────────────────────
//
// Time comes from time-saved entries (one per analysis, new messages only), added up by the
// entry's day and joined to the note's CURRENT category and status (D75):
//
//   leitura evitada = Σ valid post-its  max(0, novas − card) ÷ 1166      (req. 4)
//   triagem         = entries of ignored notes × 6 s                       (req. 5, D76)
//   tempo de volta  = leitura evitada + triagem                             (req. 6)
//   sem Pinbox      = Σ valid post-its  novas ÷ 1166 + triagem              (req. 7)
//   com Pinbox      = Σ valid post-its  card ÷ 1166
//   páginas         = Σ valid post-its  max(0, novas − card) ÷ 2000         (req. 8)
//
// A valid post-it: category ≠ SKIPPED and status ≠ REJECTED (req. 3). Entries flagged "no
// time data" count in Coverage, not in Time (req. 22): their characters are left out here.
// The Stats SQL computes the same sums; a DB test compares the two (Tech. §7).

/** Seconds to glance at an ignored email's subject and move on (req. 5, D76). */
export const TRIAGE_SECONDS = 6;
/** Characters per page, for "≈ N páginas que você não leu" (req. 8). */
export const PAGE_CHARS = 2000;

/** One time-saved entry, with its note's current placement (D75). */
export type LedgerEntry = {
  /** The entry's local day, "YYYY-MM-DD". */
  day: string;
  /** The note's current category. */
  category: NoteCategory;
  /** The note is rejected now. */
  rejected: boolean;
  newChars: number;
  cardChars: number;
  noTimeData: boolean;
};

/**
 * Entries already added up by day, current category and rejected, as the Stats query returns
 * them. Character sums cover only the entries with time data.
 */
export type LedgerGroup = {
  day: string;
  category: NoteCategory;
  rejected: boolean;
  /** Every entry in the group, flagged ones included. */
  entries: number;
  /** Entries flagged "no time data". */
  noTimeData: number;
  newChars: number;
  cardChars: number;
  /** Σ max(0, newChars − cardChars), entry by entry. */
  avoidedChars: number;
};

export type LedgerSummary = {
  /** Minutes. */
  avoided: number;
  triage: number;
  total: number;
  without: number;
  with: number;
  /** 1 − com ÷ sem, or null when "sem" is under a minute (req. 7, 22). */
  reduction: number | null;
  /** Whole pages (req. 8). */
  pages: number;
  /** Ignored entries in the period ("Ruído filtrado"). */
  ignored: number;
  /** Every entry in the period ("de N lidos", D81). */
  emails: number;
  /** Valid post-its' "no time data" entries: one per note at most (D74). */
  noTimeData: number;
  /** The pie: triage for SKIPPED, avoided reading for each category. */
  bySource: Record<TimeSavedSource, number>;
  /** Tempo de volta per day or week, every bucket of the period; they add up to `total`. */
  buckets: TimeSavedBucket[];
};

const isValidPostIt = (g: { category: NoteCategory; rejected: boolean }) =>
  g.category !== "SKIPPED" && !g.rejected;

/** Adds single entries up into groups, the way the Stats query does in SQL. */
export function groupLedger(entries: readonly LedgerEntry[]): LedgerGroup[] {
  const groups = new Map<string, LedgerGroup>();
  for (const e of entries) {
    const key = `${e.day}|${e.category}|${e.rejected}`;
    const g = groups.get(key) ?? {
      day: e.day,
      category: e.category,
      rejected: e.rejected,
      entries: 0,
      noTimeData: 0,
      newChars: 0,
      cardChars: 0,
      avoidedChars: 0,
    };
    g.entries += 1;
    if (e.noTimeData) g.noTimeData += 1;
    else {
      g.newChars += Math.max(0, e.newChars);
      g.cardChars += Math.max(0, e.cardChars);
      g.avoidedChars += Math.max(0, e.newChars - e.cardChars);
    }
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** The one calculation behind Stats' Time block, chart and pie (req. 4–8, 23–24). */
export function summarizeLedger(
  groups: readonly LedgerGroup[],
  period: TimeSavedPeriod,
): LedgerSummary {
  const bySource = Object.fromEntries(TIME_SAVED_SOURCES.map((s) => [s, 0])) as Record<
    TimeSavedSource,
    number
  >;
  const keyOf = (day: string) => (period.bucket === "week" ? mondayOf(day) : day);
  const step = period.bucket === "week" ? 7 : 1;
  const buckets = new Map<string, number>();
  for (let day = keyOf(period.from); daysBetween(day, keyOf(period.to)) >= 0;) {
    buckets.set(day, 0);
    day = addDays(day, step);
  }

  let avoidedChars = 0;
  let newChars = 0;
  let cardChars = 0;
  let ignored = 0;
  let emails = 0;
  let noTimeData = 0;
  for (const g of groups) {
    if (g.day < period.from || g.day > period.to) continue;
    emails += g.entries;
    let minutes = 0;
    if (g.category === "SKIPPED") {
      ignored += g.entries;
      minutes = (g.entries * TRIAGE_SECONDS) / 60;
      bySource.SKIPPED += minutes;
    } else if (isValidPostIt(g)) {
      avoidedChars += g.avoidedChars;
      newChars += g.newChars;
      cardChars += g.cardChars;
      noTimeData += g.noTimeData;
      minutes = g.avoidedChars / READING_CPM;
      bySource[g.category] += minutes;
    }
    const key = keyOf(g.day);
    buckets.set(key, (buckets.get(key) ?? 0) + minutes);
  }

  const avoided = avoidedChars / READING_CPM;
  const triage = (ignored * TRIAGE_SECONDS) / 60;
  const without = newChars / READING_CPM + triage;
  const withPinbox = cardChars / READING_CPM;
  return {
    avoided,
    triage,
    total: avoided + triage,
    without,
    with: withPinbox,
    reduction: without < 1 ? null : 1 - withPinbox / without,
    pages: Math.round(avoidedChars / PAGE_CHARS),
    ignored,
    emails,
    noTimeData,
    bySource,
    buckets: [...buckets].map(([start, minutes]) => ({ start, minutes })),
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

/** A note's share of time saved, from its ledger entries (PRD 0004 req. 13, D85). */
export type NoteTime = {
  /** Σ newChars of the entries with time data: the conversation the AI read. */
  conversationChars: number;
  /** Σ max(0, newChars − cardChars), entry by entry. */
  savedChars: number;
  /** The card as it is now. */
  cardChars: number;
};

/** Adds up one note's entries; "no time data" ones count nothing (req. 22). */
export function noteTime(
  entries: readonly { newChars: number; cardChars: number; noTimeData: boolean }[],
  cardChars: number,
): NoteTime {
  let conversationChars = 0;
  let savedChars = 0;
  for (const e of entries) {
    if (e.noTimeData) continue;
    conversationChars += Math.max(0, e.newChars);
    savedChars += Math.max(0, e.newChars - e.cardChars);
  }
  return { conversationChars, savedChars, cardChars };
}

/**
 * The resolve snackbar's two lines (0002 req. 14), or one when nothing was measured (D36).
 * The minutes are the note's entries' sum (PRD 0004 req. 13); the copy doesn't change.
 */
export function resolvedSnackbar(note: NoteTime): { title: string; detail: string | null } {
  if (note.conversationChars <= 0) {
    return { title: "Resolvido! Movido para Resolvidos.", detail: null };
  }
  return {
    title: `Resolvido! Você economizou ${formatSavedTime(note.savedChars / READING_CPM)} com este post-it.`,
    detail: `${formatChars(note.conversationChars)} caracteres da conversa viraram um card de ${formatChars(note.cardChars)}. Movido para Resolvidos.`,
  };
}
