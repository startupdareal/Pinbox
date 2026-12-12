// The one-time v4 backfill (PRD 0004 req. 14, D86): one time-saved entry for every note that
// has none yet, so Stats can read the ledger from day one.
//
//   day        = the local day (Settings.timeZone) of the thread's last message
//   newChars   = the note's threadChars (measured by D70's `notes:measure-chars`)
//   cardChars  = the note's cardChars
//   noTimeData = threadChars is 0: a failed analysis, or an old note never measured
//
// Notes with time data get their coverage marker (the thread's newest message), so the next
// analysis counts only messages after it. Flagged notes keep no marker (D74): a later
// analysis that works measures their whole thread. Safe to run again: notes that already
// have entries are skipped. Counts and dates only, in SQL; no text is read.

import type { PrismaClient } from "@/generated/prisma/client";

export type BackfillTimeEntriesResult = {
  /** Entries written (one per note that had none). */
  written: number;
  /** Of those, entries flagged "no time data". */
  noTimeData: number;
  /** Notes whose coverage marker was set. */
  markersSet: number;
};

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export async function backfillTimeEntries(
  db: Pick<PrismaClient, "$transaction">,
): Promise<BackfillTimeEntriesResult> {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ note_id: string; no_time_data: boolean }[]>`
      INSERT INTO "time_saved_entries"
        ("id", "user_id", "note_id", "day", "new_chars", "card_chars", "no_time_data")
      SELECT gen_random_uuid(), n."user_id", n."id",
             (t."last_message_at" AT TIME ZONE coalesce(s."time_zone", ${DEFAULT_TIME_ZONE}))::date,
             greatest(n."thread_chars", 0), greatest(n."card_chars", 0), n."thread_chars" <= 0
      FROM "notes" n
      JOIN "threads" t ON t."id" = n."thread_id"
      LEFT JOIN "settings" s ON s."user_id" = n."user_id"
      WHERE NOT EXISTS (SELECT 1 FROM "time_saved_entries" e WHERE e."note_id" = n."id")
      RETURNING "note_id", "no_time_data"`;
    const timed = rows.filter((r) => !r.no_time_data).map((r) => r.note_id);
    const markersSet = timed.length
      ? await tx.$executeRaw`
          UPDATE "notes" n
          SET "covered_until" = coalesce(
            (SELECT max(m."sent_at") FROM "messages" m WHERE m."thread_id" = n."thread_id"),
            (SELECT t."last_message_at" FROM "threads" t WHERE t."id" = n."thread_id"))
          WHERE n."id" = ANY(${timed}::uuid[]) AND n."covered_until" IS NULL`
      : 0;
    return {
      written: rows.length,
      noTimeData: rows.length - timed.length,
      markersSet,
    };
  });
}
