// D13 (task 10.3): when a "O que vira post-it" switch changes, existing notes move too.
// A category switched off sends its notes to Skipped with reason "Other"; switched on
// again, they come back. "Newsletters e promoções" brings those the LLM skipped as
// newsletters or promotions onto the board as Good to know. No LLM call: every note
// keeps what the LLM said (llmCategory, llmSkipReason) and is placed again from that.
// Notes with feedback (an override) are left alone: the user's choice wins over switches.
// So are rejected notes (D41): they're only in Stats, whatever their category.
// "Aguardando resposta" isn't one of these switches (PRD 0005 req. 34): its post-its never
// move, and a note reopened from "Respondido" as Para saber (D104) is placed as one.

import type { PrismaClient } from "@/generated/prisma/client";
import { boardCategory, switchesFrom, type Placement } from "../analysis/board-category";

type Db = Pick<PrismaClient, "settings" | "note" | "$transaction">;

/** Places every note of the user again from the current switches. Returns how many moved. */
export async function applyCategorySwitches(db: Db, userId: string): Promise<number> {
  const settings = await db.settings.findUnique({ where: { userId } });
  const switches = switchesFrom(settings);
  const notes = await db.note.findMany({
    where: {
      userId,
      override: "NONE",
      status: { not: "REJECTED" },
      category: { not: "AWAITING_REPLY" },
    },
    select: { id: true, llmCategory: true, llmSkipReason: true, category: true, skipReason: true },
  });

  // Group the notes that move by where they go, so it's one update per destination.
  const moves = new Map<string, { placement: Placement; ids: string[] }>();
  for (const note of notes) {
    const llmCategory = note.llmCategory === "AWAITING_REPLY" ? "GOOD_TO_KNOW" : note.llmCategory;
    const placement = boardCategory(
      { category: llmCategory, skipReason: note.llmSkipReason },
      switches,
    );
    if (placement.category === note.category && placement.skipReason === note.skipReason) continue;
    const key = `${placement.category}:${placement.skipReason}`;
    const group = moves.get(key) ?? { placement, ids: [] };
    group.ids.push(note.id);
    moves.set(key, group);
  }
  if (moves.size === 0) return 0;

  await db.$transaction(
    [...moves.values()].map(({ placement, ids }) =>
      db.note.updateMany({
        where: { id: { in: ids }, userId, override: "NONE", status: { not: "REJECTED" } },
        data: { category: placement.category, skipReason: placement.skipReason },
      }),
    ),
  );
  return [...moves.values()].reduce((sum, group) => sum + group.ids.length, 0);
}
