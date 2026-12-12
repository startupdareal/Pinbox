import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { loadConversation } from "@/server/queries/conversation";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let seq = 0;

const ME = "voce@exemplo.com.br";
const output = {
  waiting_on_you: [
    { text: "Confirmar o upgrade de 3 licenças", asked_on: "2026-12-08" },
    { text: "Enviar um novo contato de cobrança", asked_on: null },
  ],
  key_dates: [
    { date: "2026-12-15", label: "Pedido assinado" },
    { date: "2026-12-12", label: "Fim do preço atual" },
  ],
  timeline: [
    { from: "Dana Reyes", date: "2026-12-02", gist: "Abriu a renovação." },
    { from: "Você", date: "2026-12-03", gist: "Disse que ia confirmar." },
    { from: "Tomás Ibarra", date: "2026-12-08", gist: "Orçamento aprovado." },
    { from: "Dana Reyes", date: "2026-12-03", gist: "Pediu um contato de cobrança." },
  ],
  why_flagged: ["Uma pergunta direta para você"],
  companies: [{ email: "Dana@Northwind.com", company: "Northwind (análise)" }],
};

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

type Message = {
  from: [string | null, string];
  to?: { name: string | null; email: string }[];
  cc?: { name: string | null; email: string }[];
  mine?: boolean;
  at: string;
};

async function conversation(
  opts: {
    owner?: string;
    note?: false | { output?: Prisma.InputJsonValue | null; category?: "NEEDS_REPLY" | "SKIPPED" };
    messages?: Message[];
    state?: "DONE" | "FAILED";
  } = {},
) {
  const owner = opts.owner ?? userId;
  const messages: Message[] = opts.messages ?? [
    {
      from: ["Dana Reyes", "Dana@Northwind.com"],
      to: [{ name: "Você", email: ME }],
      cc: [{ name: "Tomás Ibarra", email: "tomas@northwind.com" }],
      at: "2026-12-02T10:00:00Z",
    },
    {
      from: ["Você", ME],
      to: [{ name: null, email: "dana@northwind.com" }],
      mine: true,
      at: "2026-12-03T10:00:00Z",
    },
    { from: ["Tomás Ibarra", "tomas@northwind.com"], at: "2026-12-08T10:00:00Z" },
  ];
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `18c${++seq}abc`,
      subject: "Renovação",
      messageCount: messages.length,
      firstMessageAt: new Date(messages[0].at),
      lastMessageAt: new Date(messages.at(-1)!.at),
      analysisState: opts.state ?? "DONE",
      messages: {
        create: messages.map((m, i) => ({
          userId: owner,
          gmailMessageId: `m${seq}-${i}`,
          sentAt: new Date(m.at),
          fromName: m.from[0],
          fromEmail: m.from[1],
          toAddresses: m.to ?? [],
          ccAddresses: m.cc ?? [],
          isFromUser: m.mine ?? false,
          labelIds: [],
          attachmentNames: [],
        })),
      },
    },
  });
  if (opts.note !== false) {
    const noteOutput = opts.note?.output === undefined ? output : opts.note.output;
    await db.note.create({
      data: {
        userId: owner,
        threadId: thread.id,
        llmCategory: opts.note?.category ?? "NEEDS_REPLY",
        category: opts.note?.category ?? "NEEDS_REPLY",
        title: "A Northwind quer um sim",
        summary: "Renovação com 3 licenças extras.",
        dueDate: new Date("2026-12-12T00:00:00Z"),
        output: noteOutput === null ? undefined : noteOutput,
        sortAt: new Date(messages.at(-1)!.at),
      },
    });
  }
  return thread;
}

describe("loadConversation (task 7.1)", () => {
  it("returns the note, the thread's details and every section", async () => {
    const thread = await conversation();
    const data = await loadConversation(db, userId, thread.id);
    expect(data).toMatchObject({
      threadId: thread.id,
      category: "NEEDS_REPLY",
      title: "A Northwind quer um sim",
      summary: "Renovação com 3 licenças extras.",
      dueDate: "2026-12-12",
      failed: false,
      messageCount: 3,
      firstMessageAt: "2026-12-02T10:00:00.000Z",
      lastMessageAt: "2026-12-08T10:00:00.000Z",
      userReplies: 1,
      waitingOnYou: [
        { text: "Confirmar o upgrade de 3 licenças", askedOn: "2026-12-08" },
        { text: "Enviar um novo contato de cobrança", askedOn: null },
      ],
      // Sorted by date.
      keyDates: [
        { date: "2026-12-12", label: "Fim do preço atual" },
        { date: "2026-12-15", label: "Pedido assinado" },
      ],
      whyFlagged: ["Uma pergunta direta para você"],
    });
    // D91: opens the connected account, whichever one the browser has first.
    expect(data?.gmailUrl).toBe(
      `https://mail.google.com/mail/?authuser=${encodeURIComponent(ME)}#all/${thread.gmailThreadId}`,
    );
  });

  it("lists everyone in the headers except the user, with companies", async () => {
    const thread = await conversation();
    await db.contact.create({
      data: { userId, email: "tomas@northwind.com", company: "Northwind", lastEmailAt: new Date() },
    });
    expect((await loadConversation(db, userId, thread.id))?.people).toEqual([
      // From the analysis (no contact row yet); the address is lowercased.
      { name: "Dana Reyes", email: "dana@northwind.com", company: "Northwind (análise)" },
      // From the contacts table.
      { name: "Tomás Ibarra", email: "tomas@northwind.com", company: "Northwind" },
    ]);
  });

  it("orders the timeline oldest first and marks the user's messages", async () => {
    const thread = await conversation();
    const timeline = (await loadConversation(db, userId, thread.id))?.timeline;
    expect(timeline?.map((t) => [t.date, t.from, t.fromUser])).toEqual([
      ["2026-12-02", "Dana Reyes", false],
      ["2026-12-03", "Você", true],
      // Same day: the model's order is kept.
      ["2026-12-03", "Dana Reyes", false],
      ["2026-12-08", "Tomás Ibarra", false],
    ]);
  });

  it("shows a skipped thread too (the skipped list links here)", async () => {
    const thread = await conversation({ note: { category: "SKIPPED" } });
    expect((await loadConversation(db, userId, thread.id))?.category).toBe("SKIPPED");
  });

  it("gives the fallback note no sections", async () => {
    const thread = await conversation({ state: "FAILED", note: { output: null } });
    expect(await loadConversation(db, userId, thread.id)).toMatchObject({
      failed: true,
      waitingOnYou: [],
      keyDates: [],
      timeline: [],
      whyFlagged: [],
    });
  });

  it("drops output items that don't fit, instead of failing", async () => {
    const thread = await conversation({
      note: {
        output: {
          waiting_on_you: [
            { text: "Ok", asked_on: "ontem" },
            { text: "Responder", asked_on: null },
          ],
          key_dates: "nenhuma",
          timeline: [{ from: "Dana", date: "2026-12-02", gist: "Oi" }, 42],
          why_flagged: ["Motivo", ""],
        },
      },
    });
    expect(await loadConversation(db, userId, thread.id)).toMatchObject({
      waitingOnYou: [{ text: "Responder", askedOn: null }],
      keyDates: [],
      timeline: [{ from: "Dana", date: "2026-12-02", gist: "Oi", fromUser: false }],
      whyFlagged: ["Motivo"],
    });
  });

  it("returns nothing (a 404) for another user's thread, a thread without a note, or a bad id", async () => {
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    const theirs = await conversation({ owner: other.id });
    const noNote = await conversation({ note: false });
    for (const id of [theirs.id, noNote.id, "0193a1b2-0000-7000-8000-000000000000", "abc", ""]) {
      expect(await loadConversation(db, userId, id)).toBeNull();
    }
  });
});

describe("an Aguardando resposta thread (PRD 0005 req. 31, D118)", () => {
  const NOW = new Date("2026-12-10T15:00:00Z");

  async function awaiting(opts: { status?: "OPEN" | "DONE"; autoReplyAt?: Date } = {}) {
    const thread = await conversation({
      messages: [
        {
          from: ["Você", ME],
          to: [{ name: "Tomás Ibarra", email: "tomas@northwind.com" }],
          mine: true,
          at: "2026-12-03T13:00:00Z",
        },
      ],
      note: false,
    });
    const note = await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: "Proposta para a Northwind",
        summary: "Você mandou a proposta e pediu a aprovação.",
        output: { why_flagged: ["Motivo da IA"] },
        sortAt: new Date("2026-12-03T13:00:00Z"),
        status: opts.status ?? "OPEN",
      },
    });
    await db.followUp.create({
      data: {
        userId,
        noteId: note.id,
        threadId: thread.id,
        sentAt: new Date("2026-12-03T13:00:00Z"),
        waitFor: "aprovação da proposta",
        recipientEmail: "tomas@northwind.com",
        recipientName: "Tomás Ibarra",
        dueAt: new Date("2026-12-08T13:00:00Z"),
        outcome: opts.status === "DONE" ? "CLOSED_BY_USER" : "OPEN",
        closedAt: opts.status === "DONE" ? NOW : null,
        autoReplyAt: opts.autoReplyAt ?? null,
      },
    });
    return { thread, note };
  }

  it("brings the cycle and the reasons from rules, not the AI's", async () => {
    await db.settings.create({ data: { userId, followUpAfterBusinessDays: 3 } });
    const { thread, note } = await awaiting({ autoReplyAt: new Date("2026-12-03T14:00:00Z") });
    const data = await loadConversation(db, userId, thread.id, NOW);
    expect(data?.awaiting).toMatchObject({
      noteId: note.id,
      state: "DUE",
      waitFor: "aprovação da proposta",
      gmailUrl: `https://mail.google.com/mail/?authuser=${encodeURIComponent(ME)}#all/${thread.gmailThreadId}`,
    });
    expect(data?.whyFlagged).toEqual([
      "Você fez uma pergunta direta e ninguém respondeu",
      "Já passou o prazo de espera de 3 dias úteis",
      "Resposta automática em 03/12",
    ]);
  });

  it("has no state once closed, and keeps the AI's reasons", async () => {
    const { thread } = await awaiting({ status: "DONE" });
    const data = await loadConversation(db, userId, thread.id, NOW);
    expect(data?.awaiting).toMatchObject({ state: null, outcome: "CLOSED_BY_USER" });
    expect(data?.whyFlagged).toEqual(["Motivo da IA"]);
  });

  it("is null on other notes", async () => {
    const thread = await conversation();
    expect((await loadConversation(db, userId, thread.id, NOW))?.awaiting).toBeNull();
  });
});
