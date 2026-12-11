import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { backfillContacts } from "@/server/contacts/backfill";
import { applyLlmCompanies } from "@/server/contacts/extract";
import type { GmailThread } from "@/server/gmail/client";
import { removeThread, saveThread } from "@/server/gmail/save-thread";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const ME = "voce@exemplo.com.br";
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: ME } })).id;
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: "sub-1",
      email: ME,
      refreshTokenEnc: "enc",
      scope: "gmail.readonly",
      status: "ACTIVE",
    },
  });
});
afterAll(() => db.$disconnect());

type Msg = { id: string; from: string; to?: string; cc?: string; at: string; sent?: boolean };

function gmailThread(id: string, messages: Msg[]): GmailThread {
  return {
    id,
    historyId: "100",
    messages: messages.map((m) => ({
      id: m.id,
      threadId: id,
      historyId: "100",
      internalDate: String(Date.parse(m.at)),
      labelIds: m.sent ? ["SENT"] : ["INBOX"],
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "From", value: m.from },
          { name: "To", value: m.to ?? ME },
          ...(m.cc ? [{ name: "Cc", value: m.cc }] : []),
          { name: "Subject", value: "Renovação" },
          { name: "Date", value: new Date(m.at).toUTCString() },
        ],
        body: { size: 0 },
      },
    })),
  } as GmailThread;
}

const save = (thread: GmailThread) => saveThread(db, userId, ME, thread, { hasParts: false });
const contacts = () =>
  db.contact.findMany({
    where: { userId },
    orderBy: { email: "asc" },
    select: {
      email: true,
      name: true,
      company: true,
      companySource: true,
      lastEmailAt: true,
      emailsFromUser: true,
    },
  });

const renewal = gmailThread("t1", [
  {
    id: "m1",
    from: "Dana Reyes <Dana@Northwind.com>",
    cc: "Tomás Ibarra <tomas@northwind.com>, GitHub <notifications@github.com>",
    at: "2026-12-02T10:00:00Z",
  },
  {
    id: "m2",
    from: `Você <${ME}>`,
    to: "dana@northwind.com",
    at: "2026-12-03T10:00:00Z",
    sent: true,
  },
  { id: "m3", from: "Ana <ana.souza@gmail.com>", at: "2026-12-04T10:00:00Z" },
]);

describe("contacts from sync (task 8.1)", () => {
  it("creates contacts from From, To and Cc, with the domain's company", async () => {
    await save(renewal);
    expect(await contacts()).toEqual([
      // Free mail: no company (D16).
      {
        email: "ana.souza@gmail.com",
        name: "Ana",
        company: null,
        companySource: null,
        lastEmailAt: new Date("2026-12-04T10:00:00Z"),
        emailsFromUser: 0,
      },
      {
        email: "dana@northwind.com",
        name: "Dana Reyes",
        company: "Northwind",
        companySource: "DOMAIN",
        lastEmailAt: new Date("2026-12-03T10:00:00Z"),
        emailsFromUser: 1,
      },
      {
        email: "tomas@northwind.com",
        name: "Tomás Ibarra",
        company: "Northwind",
        companySource: "DOMAIN",
        lastEmailAt: new Date("2026-12-02T10:00:00Z"),
        emailsFromUser: 0,
      },
    ]);
    expect(await db.threadContact.count()).toBe(3);
  });

  it("doesn't double-count when the same thread is saved again", async () => {
    await save(renewal);
    await save(renewal);
    expect((await contacts()).find((c) => c.email === "dana@northwind.com")?.emailsFromUser).toBe(
      1,
    );
  });

  it("adds up a person's threads", async () => {
    await save(renewal);
    await save(
      gmailThread("t2", [
        {
          id: "m4",
          from: `Você <${ME}>`,
          to: "dana@northwind.com",
          at: "2026-12-08T10:00:00Z",
          sent: true,
        },
      ]),
    );
    expect((await contacts()).find((c) => c.email === "dana@northwind.com")).toMatchObject({
      lastEmailAt: new Date("2026-12-08T10:00:00Z"),
      emailsFromUser: 2,
    });
  });

  it("updates figures when a thread loses a message, and removes people who left", async () => {
    await save(renewal);
    // t1 again, with only its first message.
    await save(
      gmailThread("t1", [
        { id: "m1", from: "Dana Reyes <dana@northwind.com>", at: "2026-12-02T10:00:00Z" },
      ]),
    );
    expect((await contacts()).map((c) => [c.email, c.emailsFromUser])).toEqual([
      ["dana@northwind.com", 0],
    ]);
  });

  it("removes contacts with a thread deleted in Gmail (D20), keeping those with other threads", async () => {
    await save(renewal);
    await save(
      gmailThread("t2", [
        { id: "m9", from: "Dana Reyes <dana@northwind.com>", at: "2026-12-01T10:00:00Z" },
      ]),
    );
    await removeThread(db, userId, "t1");
    expect(await contacts()).toEqual([
      expect.objectContaining({
        email: "dana@northwind.com",
        lastEmailAt: new Date("2026-12-01T10:00:00Z"),
        emailsFromUser: 0,
      }),
    ]);
  });

  it("takes an LLM-named company only where the domain gave none (D16)", async () => {
    await save(renewal);
    await applyLlmCompanies(db, userId, [
      { email: "Ana.Souza@gmail.com", company: "Padaria Pão Bom" },
      { email: "dana@northwind.com", company: "Northwind Traders" },
    ]);
    const all = await contacts();
    expect(all.find((c) => c.email === "ana.souza@gmail.com")).toMatchObject({
      company: "Padaria Pão Bom",
      companySource: "LLM",
    });
    expect(all.find((c) => c.email === "dana@northwind.com")).toMatchObject({
      company: "Northwind",
      companySource: "DOMAIN",
    });
  });

  it("keeps contacts per user", async () => {
    await save(renewal);
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    expect(await db.contact.count({ where: { userId: other.id } })).toBe(0);
  });
});

describe("backfillContacts", () => {
  it("builds contacts for threads saved before 8.1, and can run again", async () => {
    await save(renewal);
    await db.threadContact.deleteMany();
    await db.contact.deleteMany();
    const thread = await db.thread.findFirstOrThrow({ where: { userId } });
    await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "NEEDS_REPLY",
        category: "NEEDS_REPLY",
        title: "T",
        summary: "S",
        sortAt: new Date(),
        output: { companies: [{ email: "ana.souza@gmail.com", company: "Padaria Pão Bom" }] },
      },
    });

    await expect(backfillContacts(db, userId)).resolves.toEqual({ threads: 1 });
    await backfillContacts(db, userId);
    const all = await contacts();
    expect(all.map((c) => [c.email, c.company, c.emailsFromUser])).toEqual([
      ["ana.souza@gmail.com", "Padaria Pão Bom", 0],
      ["dana@northwind.com", "Northwind", 1],
      ["tomas@northwind.com", "Northwind", 0],
    ]);
  });
});
