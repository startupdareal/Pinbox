import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteStatus } from "@/generated/prisma/enums";
import { loadContacts } from "@/server/queries/contacts";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const now = new Date("2026-12-10T15:00:00Z");
const TZ = "America/Sao_Paulo";
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function contact(email: string, extra: { lastEmailAt?: Date; emailsFromUser?: number } = {}) {
  return db.contact.create({
    data: {
      userId,
      email,
      name: email.split("@")[0],
      company: "Northwind",
      companySource: "DOMAIN",
      lastEmailAt: extra.lastEmailAt ?? now,
      emailsFromUser: extra.emailsFromUser ?? 0,
    },
  });
}

async function thread(
  contactIds: string[],
  note?: {
    category: NoteCategory;
    status?: NoteStatus;
    title: string;
    sortAt: Date;
    dueDate?: Date;
  },
) {
  seq += 1;
  const t = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: "S",
      messageCount: 1,
      firstMessageAt: now,
      lastMessageAt: now,
    },
  });
  for (const contactId of contactIds) {
    await db.threadContact.create({ data: { threadId: t.id, contactId, lastSeenAt: now } });
  }
  if (note) {
    await db.note.create({
      data: {
        userId,
        threadId: t.id,
        llmCategory: note.category,
        category: note.category,
        status: note.status ?? "OPEN",
        title: note.title,
        summary: "…",
        sortAt: note.sortAt,
        dueDate: note.dueDate,
      },
    });
  }
  return t;
}

describe("loadContacts (task 8.3)", () => {
  it("builds each row: threads, newest open topic, status and last email", async () => {
    const dana = await contact("dana@northwind.com");
    await thread([dana.id], {
      category: "NEEDS_ACTION",
      title: "Antigo",
      sortAt: new Date("2026-12-01T10:00:00Z"),
    });
    const renewal = await thread([dana.id], {
      category: "NEEDS_REPLY",
      title: "Renovação",
      sortAt: new Date("2026-12-09T10:00:00Z"),
    });
    await thread([dana.id], {
      category: "SKIPPED",
      title: "Newsletter",
      sortAt: new Date("2026-12-10T10:00:00Z"),
    });
    await thread([dana.id], {
      category: "GOOD_TO_KNOW",
      status: "DONE",
      title: "Feito",
      sortAt: new Date("2026-12-10T11:00:00Z"),
    });

    const [row] = await loadContacts(db, userId, now, TZ);
    expect(row).toEqual({
      id: dana.id,
      name: "dana",
      email: "dana@northwind.com",
      company: "Northwind",
      lastEmail: "Hoje",
      threads: 4,
      openTopic: { title: "Renovação", threadId: renewal.id },
      status: { kind: "WAITING_ON_YOU", label: "Esperando por você" },
    });
  });

  it("works out deadlines, out of touch and up to date", async () => {
    const marco = await contact("marco@x.com", { lastEmailAt: new Date("2026-12-09T15:00:00Z") });
    await thread([marco.id], {
      category: "DEADLINE",
      title: "Docs",
      sortAt: now,
      dueDate: new Date("2026-12-14"),
    });
    const carlos = await contact("carlos@x.com", {
      lastEmailAt: new Date("2026-11-01T15:00:00Z"),
      emailsFromUser: 4,
    });
    await thread([carlos.id]);
    await contact("sam@x.com", { lastEmailAt: new Date("2026-12-07T15:00:00Z") });

    const rows = await loadContacts(db, userId, now, TZ);
    // Newest last email first.
    expect(
      rows.map((r) => [r.email, r.lastEmail, r.status.label, r.openTopic?.title ?? null]),
    ).toEqual([
      ["marco@x.com", "Ontem", "Prazo 14/12", "Docs"],
      ["sam@x.com", "07/12", "Em dia", null],
      ["carlos@x.com", "01/11", "Sem contato", null],
    ]);
  });

  it("shows only the user's contacts", async () => {
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await db.contact.create({ data: { userId: other.id, email: "x@y.com", lastEmailAt: now } });
    await contact("dana@northwind.com");
    expect((await loadContacts(db, userId, now, TZ)).map((r) => r.email)).toEqual([
      "dana@northwind.com",
    ]);
  });
});
