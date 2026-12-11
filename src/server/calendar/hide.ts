import type { PrismaClient } from "@/generated/prisma/client";

// "Não é um compromisso" (PRD 0002 req. 51; task 9.5): hides the event and saves a
// NOT_AN_EVENT feedback event. "Desfazer" shows it again and deletes that feedback event,
// so an undone click doesn't count anywhere (as the board's "Desfazer" does, 6.6).

type Db = Pick<PrismaClient, "calendarEvent" | "feedbackEvent" | "$transaction">;

export type HideResult = { ok: true; feedbackId: string } | { ok: false; reason: "not_found" };

export async function hideEvent(db: Db, userId: string, eventId: string): Promise<HideResult> {
  return db.$transaction(async (tx) => {
    const event = await tx.calendarEvent.findFirst({
      where: { id: eventId, userId, hidden: false },
      select: { threadId: true, note: { select: { category: true } } },
    });
    if (!event) return { ok: false, reason: "not_found" } as const;
    await tx.calendarEvent.update({ where: { id: eventId }, data: { hidden: true } });
    const feedback = await tx.feedbackEvent.create({
      data: {
        userId,
        threadId: event.threadId,
        kind: "NOT_AN_EVENT",
        category: event.note.category,
        calendarEventId: eventId,
      },
      select: { id: true },
    });
    return { ok: true, feedbackId: feedback.id } as const;
  });
}

export async function unhideEvent(
  db: Db,
  userId: string,
  feedbackId: string,
): Promise<{ ok: boolean }> {
  return db.$transaction(async (tx) => {
    const feedback = await tx.feedbackEvent.findFirst({
      where: { id: feedbackId, userId, kind: "NOT_AN_EVENT" },
      select: { calendarEventId: true },
    });
    if (!feedback?.calendarEventId) return { ok: false };
    await tx.calendarEvent.updateMany({
      where: { id: feedback.calendarEventId, userId },
      data: { hidden: false },
    });
    await tx.feedbackEvent.delete({ where: { id: feedbackId } });
    return { ok: true };
  });
}
