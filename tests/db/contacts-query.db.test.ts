import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteStatus } from "@/generated/prisma/enums";
import { loadContacts } from "@/server/queries/contacts";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const now = new Date("2026-12-10T15:00:00Z");
const TZ = "America/Sao_Paulo";
/** A 30-day reading window, so every thread below counts unless a test says otherwise. */
const WINDOW = new Date("2026-11-10T15:00:00Z");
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

    const [row] = await loadContacts(db, userId, now, TZ, WINDOW);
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
    const sam = await contact("sam@x.com", { lastEmailAt: new Date("2026-12-07T15:00:00Z") });
    await thread([sam.id]);

    const rows = await loadContacts(db, userId, now, TZ, WINDOW);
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
    await thread([(await contact("dana@northwind.com")).id]);
    expect((await loadContacts(db, userId, now, TZ, WINDOW)).map((r) => r.email)).toEqual([
      "dana@northwind.com",
    ]);
  });

  it("counts only threads inside the reading window (D40)", async () => {
    const dana = await contact("dana@northwind.com");
    // An open Needs reply from 10 days ago, and a fresh Good to know.
    const old = await thread([dana.id], {
      category: "NEEDS_REPLY",
      title: "Antigo",
      sortAt: new Date("2026-11-30T10:00:00Z"),
    });
    await db.thread.update({
      where: { id: old.id },
      data: { lastMessageAt: new Date("2026-11-30T10:00:00Z") },
    });
    await thread([dana.id], { category: "GOOD_TO_KNOW", title: "Novo", sortAt: now });
    // Only an old thread: not listed with a 7-day window.
    const lena = await contact("lena@x.com", { lastEmailAt: new Date("2026-11-30T10:00:00Z") });
    const lenaThread = await thread([lena.id]);
    await db.thread.update({
      where: { id: lenaThread.id },
      data: { lastMessageAt: new Date("2026-11-30T10:00:00Z") },
    });
    // No email for 40 days: "Sem contato" stays listed, whatever the window.
    await contact("carlos@x.com", {
      lastEmailAt: new Date("2026-11-01T15:00:00Z"),
      emailsFromUser: 4,
    });

    const week = new Date("2026-12-03T15:00:00Z");
    const rows = await loadContacts(db, userId, now, TZ, week);
    expect(
      rows.map((r) => [r.email, r.threads, r.status.label, r.openTopic?.title ?? null]),
    ).toEqual([
      ["dana@northwind.com", 1, "Em dia", "Novo"],
      ["carlos@x.com", 0, "Sem contato", null],
    ]);

    const month = await loadContacts(db, userId, now, TZ, WINDOW);
    expect(month.find((r) => r.email === "dana@northwind.com")).toMatchObject({
      threads: 2,
      status: { label: "Esperando por você" },
    });
    expect(month.map((r) => r.email)).toContain("lena@x.com");
  });
});

describe("Aguardando resposta (PRD 0005 req. 32, D113)", () => {
  /** An Aguardando post-it to `recipient`, on a thread whose last message is `lastAt`. */
  async function awaiting(
    recipient: string,
    lastAt: Date,
    opts: { outcome?: "OPEN" | "BOUNCED"; title?: string; contactId?: string } = {},
  ) {
    seq += 1;
    const t = await db.thread.create({
      data: {
        userId,
        gmailThreadId: `g${seq}`,
        subject: "S",
        messageCount: 1,
        firstMessageAt: lastAt,
        lastMessageAt: lastAt,
      },
    });
    if (opts.contactId) {
      await db.threadContact.create({
        data: { threadId: t.id, contactId: opts.contactId, lastSeenAt: lastAt },
      });
    }
    const n = await db.note.create({
      data: {
        userId,
        threadId: t.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: opts.title ?? "Proposta",
        summary: "…",
        sortAt: lastAt,
      },
    });
    await db.followUp.create({
      data: {
        userId,
        noteId: n.id,
        threadId: t.id,
        sentAt: lastAt,
        waitFor: "aprovação",
        recipientEmail: recipient,
        dueAt: lastAt,
        outcome: opts.outcome ?? "OPEN",
      },
    });
    return t;
  }

  it("marks the recipient, links the topic to that thread, even outside the window", async () => {
    const tomas = await contact("tomas@northwind.com", {
      lastEmailAt: new Date("2026-10-01T12:00:00Z"),
    });
    const old = await awaiting("Tomas@Northwind.com", new Date("2026-10-01T12:00:00Z"), {
      title: "Proposta antiga",
      contactId: tomas.id,
    });
    const [row] = await loadContacts(db, userId, now, TZ, WINDOW);
    expect(row).toMatchObject({
      email: "tomas@northwind.com",
      status: { kind: "AWAITING_REPLY", label: "Aguardando resposta" },
      openTopic: { title: "Proposta antiga", threadId: old.id },
    });
  });

  it("lets a higher status win, and leaves out bounced ones and other people", async () => {
    const lena = await contact("lena@northwind.com");
    const dana = await contact("dana@northwind.com");
    await thread([lena.id], { category: "NEEDS_ACTION", title: "Formulário", sortAt: now });
    await awaiting("lena@northwind.com", now, { contactId: lena.id });
    await awaiting("dana@northwind.com", now, { outcome: "BOUNCED", contactId: dana.id });
    const rows = await loadContacts(db, userId, now, TZ, WINDOW);
    const byEmail = new Map(rows.map((r) => [r.email, r]));
    expect(byEmail.get("lena@northwind.com")?.status.kind).toBe("NEEDS_ACTION");
    expect(byEmail.get("lena@northwind.com")?.openTopic?.title).toBe("Formulário");
    expect(byEmail.get("dana@northwind.com")?.status.kind).toBe("UP_TO_DATE");
    // Dana's only open note is an Aguardando one she doesn't owe: no topic.
    expect(byEmail.get("dana@northwind.com")?.openTopic).toBeNull();
  });

  it("drops them with the switch off", async () => {
    const tomas = await contact("tomas@northwind.com", {
      lastEmailAt: new Date("2026-10-01T12:00:00Z"),
    });
    await awaiting("tomas@northwind.com", new Date("2026-10-01T12:00:00Z"), {
      contactId: tomas.id,
    });
    expect(await loadContacts(db, userId, now, TZ, WINDOW, false)).toEqual([]);
  });
});
