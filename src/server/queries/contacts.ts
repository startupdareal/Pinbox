import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ContactRow } from "@/lib/contacts";
import { contactStatusLabel } from "@/lib/copy";
import { formatDayRelative } from "@/lib/format";
import { requireUser } from "../auth/session";
import { contactStatus } from "../contacts/status";
import { getDb } from "../db";

// The Contacts screen (PRD req. 37–38; task 8.3): every contact with its threads' notes,
// turned into rows. Newest last email first. Bounded by the 30-day import (D4), so loaded
// whole; filtering and search run in the page.

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export async function loadContacts(
  db: Pick<PrismaClient, "contact">,
  userId: string,
  now: Date,
  timeZone: string,
): Promise<ContactRow[]> {
  const contacts = await db.contact.findMany({
    where: { userId },
    orderBy: [{ lastEmailAt: "desc" }, { email: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      company: true,
      lastEmailAt: true,
      emailsFromUser: true,
      threads: {
        select: {
          thread: {
            select: {
              id: true,
              note: {
                select: { category: true, status: true, dueDate: true, title: true, sortAt: true },
              },
            },
          },
        },
      },
    },
  });

  return contacts.map((contact) => {
    const notes = contact.threads.flatMap(({ thread }) =>
      thread.note ? [{ ...thread.note, threadId: thread.id }] : [],
    );
    const status = contactStatus(
      { notes, lastEmailAt: contact.lastEmailAt, emailsFromUser: contact.emailsFromUser },
      now,
    );
    const topic = notes
      .filter((note) => note.status === "OPEN" && note.category !== "SKIPPED")
      .sort((a, b) => b.sortAt.getTime() - a.sortAt.getTime())[0];
    return {
      id: contact.id,
      name: contact.name,
      email: contact.email,
      company: contact.company,
      lastEmail: formatDayRelative(contact.lastEmailAt, now, timeZone),
      threads: contact.threads.length,
      openTopic: topic ? { title: topic.title, threadId: topic.threadId } : null,
      status: { kind: status.kind, label: contactStatusLabel(status) },
    };
  });
}

export async function getContactsData(): Promise<{ contacts: ContactRow[] }> {
  const user = await requireUser();
  const db = getDb();
  const settings = await db.settings.findUnique({
    where: { userId: user.id },
    select: { timeZone: true },
  });
  const contacts = await loadContacts(
    db,
    user.id,
    new Date(),
    settings?.timeZone ?? DEFAULT_TIME_ZONE,
  );
  return { contacts };
}
