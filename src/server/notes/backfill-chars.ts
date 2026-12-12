// The one-time v2 backfill (PRD 0002 req. 57; task 1.7, D35). Pinbox never stored email
// text, so threadChars can't be rebuilt: it stays 0 for notes from before v2, which count
// as no time saved. cardChars is recomputed for every note from its stored card text.

import type { PrismaClient } from "@/generated/prisma/client";

export type BackfillCharsResult = {
  /** Notes whose cardChars changed (0 on a second run). */
  cardCharsUpdated: number;
  /** Notes with threadChars = 0 (unknown), left as they are. */
  threadCharsUnknown: number;
};

export async function backfillNoteChars(
  db: Pick<PrismaClient, "$executeRaw" | "note">,
): Promise<BackfillCharsResult> {
  // One statement, the same count as cardChars() in chars.ts (char_length = code points).
  const cardCharsUpdated = await db.$executeRaw`
    UPDATE "notes"
    SET "card_chars" = char_length("title") + char_length("summary") + coalesce(char_length("task"), 0)
    WHERE "card_chars" IS DISTINCT FROM
      char_length("title") + char_length("summary") + coalesce(char_length("task"), 0)`;
  const threadCharsUnknown = await db.note.count({ where: { threadChars: 0 } });
  return { cardCharsUpdated, threadCharsUnknown };
}
