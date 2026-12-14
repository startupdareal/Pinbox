// The main board's reading-window filter (PRD 0002 req. 8; PRD 0005 req. 12, D103), on its
// own so the worker can use it too: "Sugerir quadros" reads the same post-its as the board
// (PRD 0008 req. 12, D203). No Next.js imports here.

import type { Prisma } from "@/generated/prisma/client";

/** The `where` for the reading window, with the Aguardando exemption. Exported for tests. */
export function windowFilter(
  windowStart: Date | undefined,
  showAwaiting: boolean,
): Prisma.NoteWhereInput {
  if (!showAwaiting) {
    return {
      category: { notIn: ["SKIPPED", "AWAITING_REPLY"] },
      ...(windowStart ? { thread: { lastMessageAt: { gte: windowStart } } } : {}),
    };
  }
  if (!windowStart) return { category: { not: "SKIPPED" } };
  return {
    OR: [
      {
        category: { notIn: ["SKIPPED", "AWAITING_REPLY"] },
        thread: { lastMessageAt: { gte: windowStart } },
      },
      { category: "AWAITING_REPLY", status: "OPEN" },
      {
        category: "AWAITING_REPLY",
        status: "DONE",
        followUps: {
          some: {
            OR: [{ closedAt: { gte: windowStart } }, { answeredAt: { gte: windowStart } }],
          },
        },
      },
    ],
  };
}
