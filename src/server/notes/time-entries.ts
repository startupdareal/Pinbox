// The time-saved ledger (PRD 0004 req. 2; D71–D74): which messages an analysis covers for
// the first time, and the entry it writes. Pure, so process-thread and the backfill agree.
//
//   - New messages are the visible ones sent after the note's `coveredUntil` (D72).
//   - An analysis with time data writes one entry for them and moves the marker to the
//     newest. Nothing new: no entry, the marker stays.
//   - A failed analysis (the gray note) writes a "no time data" entry for them, with 0
//     characters, and leaves the marker where it was (D74), so a later analysis that works
//     counts those messages. A note keeps at most one "no time data" entry: any analysis that
//     writes an entry replaces the old ones, since its new messages include theirs.
//
// `day` is the local day, in the user's time zone when written, of the newest message the
// entry covers (D73, D87). Counts and dates only: never the text.

import { localDay } from "@/lib/local-day";

/** One visible message of the thread, as cleaned for the AI (CleanMessage has both). */
export type LedgerMessage = { sentAt: Date; fullChars: number };

export type EntryDraft = {
  /** "YYYY-MM-DD", in the user's time zone. */
  day: string;
  newChars: number;
  cardChars: number;
  noTimeData: boolean;
};

export type LedgerUpdate = {
  /** The entry to write, or null when the analysis covered no new message. */
  entry: EntryDraft | null;
  /** The note's marker after this analysis. */
  coveredUntil: Date | null;
  /** Delete the note's "no time data" entries before writing this one (D74). */
  replaceNoTimeData: boolean;
};

/** The messages sent after the marker; all of them when there is none yet (D72). */
export function newMessages<M extends LedgerMessage>(
  messages: readonly M[],
  coveredUntil: Date | null,
): M[] {
  if (!coveredUntil) return [...messages];
  return messages.filter((m) => m.sentAt.getTime() > coveredUntil.getTime());
}

/** The newest `sentAt` of a non-empty list. */
function newest(messages: readonly LedgerMessage[]): Date {
  return new Date(Math.max(...messages.map((m) => m.sentAt.getTime())));
}

/** What one analysis adds to the note's ledger. */
export function ledgerUpdate(input: {
  messages: readonly LedgerMessage[];
  coveredUntil: Date | null;
  cardChars: number;
  timeZone: string;
  /** The analysis failed: the gray fallback note (PRD req. 19). */
  failed: boolean;
}): LedgerUpdate {
  const fresh = newMessages(input.messages, input.coveredUntil);
  if (fresh.length === 0) {
    return { entry: null, coveredUntil: input.coveredUntil, replaceNoTimeData: false };
  }
  const last = newest(fresh);
  const day = localDay(last, input.timeZone);
  if (input.failed) {
    return {
      entry: { day, newChars: 0, cardChars: input.cardChars, noTimeData: true },
      coveredUntil: input.coveredUntil,
      replaceNoTimeData: true,
    };
  }
  return {
    entry: {
      day,
      newChars: fresh.reduce((sum, m) => sum + Math.max(0, m.fullChars), 0),
      cardChars: input.cardChars,
      noTimeData: false,
    },
    coveredUntil: last,
    replaceNoTimeData: true,
  };
}

/** "2026-12-11" → the Date Prisma stores in a @db.Date column. */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}
