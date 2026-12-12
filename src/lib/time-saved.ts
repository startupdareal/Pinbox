// Time saved (PRD 0002 §4.6; PRD 0004 §4.1): how much reading Pinbox spared the user. One
// pure calculation, used by Stats, the board's 7-day line and the resolve snackbar, so they
// always agree.
//
// Time comes from time-saved entries (one per analysis, covering only the messages that
// were new to it), added up by the entry's day and joined to the note's CURRENT category
// and status (D75):
//
//   leitura evitada = Σ valid post-its  max(0, novas − card) ÷ 1166      (req. 4)
//   triagem         = entries of ignored notes × 6 s                       (req. 5, D76)
//   tempo de volta  = leitura evitada + triagem                             (req. 6)
//   sem Pinbox      = Σ valid post-its  novas ÷ 1166 + triagem              (req. 7)
//   com Pinbox      = Σ valid post-its  card ÷ 1166
//   páginas         = Σ valid post-its  max(0, novas − card) ÷ 2000         (req. 8)
//
// A valid post-it: category ≠ SKIPPED and status ≠ REJECTED (req. 3), so rejecting a
// post-it takes its time out and undoing brings it back (req. 11). Entries flagged "no time
// data" (failed analyses, unmeasured old notes) count in Coverage, not in Time (req. 22).
// The Stats SQL computes the same sums; a DB test compares the two (Tech. §7).

import type { NoteCategory } from "@/generated/prisma/enums";
import { addDays, daysBetween, mondayOf } from "./local-day";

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

export type TimeSavedBucket = {
  /** The bucket's first day, "YYYY-MM-DD" (a Monday for weeks). */
  start: string;
  minutes: number;
};

export type TimeSavedPeriod = { from: string; to: string; bucket: "day" | "week" };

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

/**
 * The pie slice for a valid post-it's time. An "Aguardando resposta" note writes no time of
 * its own (PRD 0005 req. 10); the entries it has are from before, usually as a Needs reply
 * note the user answered (D106), so they count there (D107).
 */
const ledgerSource = (category: Exclude<NoteCategory, "SKIPPED">): TimeSavedSource =>
  category === "AWAITING_REPLY" ? "NEEDS_REPLY" : category;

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
      bySource[ledgerSource(g.category)] += minutes;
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

/**
 * The Stats tile (req. 23): "4h 52min", "5h 04min" (PRD 0004 req. 16), "52 min" under an
 * hour, "3h" on the hour.
 */
export function formatSavedTotal(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}min`;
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
