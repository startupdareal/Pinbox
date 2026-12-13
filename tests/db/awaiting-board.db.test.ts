import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FollowUpOutcome, NoteStatus } from "@/generated/prisma/client";
import { dueAtFor } from "@/lib/awaiting";
import { writeNudgeText, type NudgeTextDeps } from "@/server/awaiting/nudge-text";
import { nudgeOffChannel, undoOffChannel } from "@/server/awaiting/off-channel";
import { loadMatchThreads } from "@/server/boards/match";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { GmailApiError } from "@/server/gmail/client";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { llmCallRecorder } from "@/server/llm/call-log";
import { generateJson } from "@/server/llm/gateway";
import { generateForUser } from "@/server/llm/user-llm";
import { log } from "@/server/log";
import { loadBoardNotes } from "@/server/queries/board";
import { message, part } from "../fixtures/gmail-messages";
import { createTestDb, resetTestDb } from "./test-db";

// PRD 0005 req. 11, 15, 25–27 (task 4.0): the board's Aguardando post-its, the follow-up
// text and "Já cobrei por outro canal".

const db = createTestDb();
const USER_EMAIL = "voce@exemplo.com.br";
const TZ = "America/Sao_Paulo";
const NOW = new Date("2026-12-10T15:00:00Z"); // Thursday
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({
      data: {
        email: USER_EMAIL,
        settings: { create: { readWindowDays: 7, timeZone: TZ, followUpAfterBusinessDays: 3 } },
      },
    })
  ).id;
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: "g-1",
      email: USER_EMAIL,
      scope: "openid https://www.googleapis.com/auth/gmail.readonly",
      historyId: 1000n,
      firstSyncCompletedAt: NOW,
    },
  });
});
afterAll(() => db.$disconnect());

async function awaitingNote(
  sentAt: Date,
  opts: {
    status?: NoteStatus;
    outcome?: FollowUpOutcome;
    bouncedAt?: Date;
    owner?: string;
  } = {},
) {
  const owner = opts.owner ?? userId;
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `18c00000000000${String(++seq).padStart(2, "0")}`,
      subject: "Proposta",
      messageCount: 1,
      firstMessageAt: sentAt,
      lastMessageAt: sentAt,
      analysisState: "DONE",
    },
  });
  const note = await db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory: "AWAITING_REPLY",
      category: "AWAITING_REPLY",
      title: `Proposta ${seq}`,
      summary: "Você mandou a proposta revisada.",
      sortAt: sentAt,
      status: opts.status ?? "OPEN",
    },
  });
  const cycle = await db.followUp.create({
    data: {
      userId: owner,
      noteId: note.id,
      threadId: thread.id,
      sentAt,
      waitFor: "a proposta revisada",
      recipientEmail: "tomas@northwind.example",
      recipientName: "Tomás Ibarra",
      recipientCompany: "Northwind",
      dueAt: dueAtFor({ sentAt, lastNudgeAt: null }, 3, TZ),
      outcome: opts.outcome ?? "OPEN",
      bouncedAt: opts.bouncedAt ?? null,
      closedAt: opts.status === "DONE" ? NOW : null,
    },
  });
  return { note, thread, cycle };
}

const board = () =>
  loadBoardNotes(db, userId, undefined, daysAgo(7), true, true, {
    now: NOW,
    accountEmail: USER_EMAIL,
  });

describe("the board's Aguardando post-its (req. 11, 25, 26)", () => {
  it("brings the cycle, its state, the sort key and the Gmail link", async () => {
    const waiting = await awaitingNote(daysAgo(1)); // due on Monday 14
    const due = await awaitingNote(daysAgo(8));
    const bounced = await awaitingNote(daysAgo(3), {
      outcome: "BOUNCED",
      bouncedAt: daysAgo(2),
    });
    const notes = await board();
    const byId = new Map(notes.map((n) => [n.id, n]));

    const w = byId.get(waiting.note.id)!;
    expect(w.category).toBe("AWAITING_REPLY");
    expect(w.awaiting).toMatchObject({
      state: "WAITING",
      outcome: "OPEN",
      waitFor: "a proposta revisada",
      recipient: { name: "Tomás Ibarra", email: "tomas@northwind.example", company: "Northwind" },
      nudgesInThread: 0,
      nudgesOffChannel: 0,
      gmailUrl: `https://mail.google.com/mail/?authuser=voce%40exemplo.com.br#all/${waiting.thread.gmailThreadId}`,
    });
    expect(w.sortAt).toBe(daysAgo(1).toISOString());

    const d = byId.get(due.note.id)!;
    expect(d.awaiting?.state).toBe("DUE");
    expect(d.sortAt).toBe(due.cycle.dueAt.toISOString());

    const b = byId.get(bounced.note.id)!;
    expect(b.awaiting?.state).toBe("UNDELIVERED");
    expect(b.sortAt).toBe(daysAgo(2).toISOString());
  });

  it("has no state once resolved: the outcome names the tag", async () => {
    const closed = await awaitingNote(daysAgo(2), { status: "DONE", outcome: "CLOSED_BY_USER" });
    const [note] = await board();
    expect(note.id).toBe(closed.note.id);
    expect(note.resolved).toBe(true);
    expect(note.awaiting).toMatchObject({ state: null, outcome: "CLOSED_BY_USER" });
  });
});

describe("Já cobrei por outro canal (req. 15, 27)", () => {
  it("adds an off-channel follow-up and restarts the wait from now", async () => {
    const { note, cycle } = await awaitingNote(daysAgo(8));
    const result = await nudgeOffChannel(db, userId, note.id, NOW);
    expect(result).toMatchObject({ ok: true, businessDays: 3 });
    const after = await db.followUp.findUniqueOrThrow({ where: { id: cycle.id } });
    expect(after).toMatchObject({ nudgesOffChannel: 1, nudgesInThread: 0, lastNudgeAt: NOW });
    expect(after.dueAt).toEqual(dueAtFor({ sentAt: after.sentAt, lastNudgeAt: NOW }, 3, TZ));
    expect((await board())[0].awaiting?.state).toBe("WAITING");
  });

  it("Desfazer takes it back within the undo window, not after", async () => {
    const { note, cycle } = await awaitingNote(daysAgo(8));
    const first = await nudgeOffChannel(db, userId, note.id, NOW);
    if (!first.ok) throw new Error("expected ok");
    expect(await undoOffChannel(db, userId, first.nudgeId, new Date(NOW.getTime() + 5000))).toEqual(
      {
        ok: true,
      },
    );
    const after = await db.followUp.findUniqueOrThrow({ where: { id: cycle.id } });
    expect(after).toMatchObject({ nudgesOffChannel: 0, lastNudgeAt: null, dueAt: cycle.dueAt });

    const second = await nudgeOffChannel(db, userId, note.id, NOW);
    if (!second.ok) throw new Error("expected ok");
    expect(await undoOffChannel(db, userId, second.nudgeId, new Date(NOW.getTime() + DAY))).toEqual(
      { ok: false, reason: "too_late" },
    );
  });

  it("refuses a bounced, resolved or someone else's post-it", async () => {
    const bounced = await awaitingNote(daysAgo(3), { outcome: "BOUNCED", bouncedAt: daysAgo(2) });
    const done = await awaitingNote(daysAgo(3), { status: "DONE", outcome: "CLOSED_BY_USER" });
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    const theirs = await awaitingNote(daysAgo(3), { owner: other });
    for (const { note } of [bounced, done, theirs]) {
      expect(await nudgeOffChannel(db, userId, note.id, NOW)).toEqual({
        ok: false,
        reason: "not_found",
      });
    }
    expect(await db.followUpNudge.count()).toBe(0);
  });
});

describe("the follow-up text (req. 27, D111)", () => {
  const sentMessage = (gmailThreadId: string) =>
    message({
      id: "18c00000000000a1",
      threadId: gmailThreadId,
      labelIds: ["SENT"],
      internalDate: String(daysAgo(8).getTime()),
      headers: {
        From: `Você <${USER_EMAIL}>`,
        To: "Tomás Ibarra <tomas@northwind.example>",
        Subject: "Proposta revisada",
        Date: daysAgo(8).toUTCString(),
      },
      payload: part("text/plain", {
        headers: { "Content-Type": 'text/plain; charset="UTF-8"' },
        text: "Oi Tomás, segue a proposta revisada. Consegue me dizer até sexta se aprova?",
      }),
    });

  function deps(overrides: Partial<NudgeTextDeps> = {}) {
    const getThread = vi.fn(async (id: string) => ({ id, messages: [sentMessage(id)] }));
    const generate = vi.fn(async () => ({
      data: { text: "Oi, Tomás! Conseguiu ver a proposta que enviei no dia 02/12?" },
      model: "llama3.1",
      attempts: 1,
      usage: { inputTokens: 10, outputTokens: 10 },
      provider: "OLLAMA" as const,
    }));
    const d: NudgeTextDeps = {
      db,
      gmail: () => ({ getThread }),
      generate: generate as unknown as NudgeTextDeps["generate"],
      now: () => NOW,
      log,
      ...overrides,
    };
    return { d, getThread, generate };
  }

  const connect = () =>
    db.llmConnection.create({
      data: { userId, provider: "OLLAMA", model: "llama3.1", status: "CONNECTED" },
    });

  it("reads the thread from Gmail and asks the AI once, purpose NUDGE; stores nothing", async () => {
    await connect();
    const { note, thread } = await awaitingNote(daysAgo(8));
    const before = await db.followUp.findFirstOrThrow({ where: { noteId: note.id } });
    const { d, getThread, generate } = deps();
    const result = await writeNudgeText(userId, note.id, d);
    expect(result).toEqual({
      ok: true,
      text: "Oi, Tomás! Conseguiu ver a proposta que enviei no dia 02/12?",
    });
    expect(getThread).toHaveBeenCalledWith(thread.gmailThreadId, { format: "full" });
    expect(generate).toHaveBeenCalledTimes(1);
    const [owner, input] = generate.mock.calls[0] as unknown as [
      string,
      { purpose: string; threadId: string; prompt: string; schemaName: string },
    ];
    expect(owner).toBe(userId);
    expect(input).toMatchObject({
      purpose: "NUDGE",
      threadId: thread.id,
      schemaName: "nudge_text",
    });
    expect(input.prompt).toContain("Tomás Ibarra");
    expect(input.prompt).toContain("a proposta revisada");
    expect(input.prompt).toContain("Consegue me dizer até sexta se aprova?");
    // Nothing about the text lands in the database.
    expect(await db.followUp.findFirstOrThrow({ where: { noteId: note.id } })).toEqual(before);
  });

  it("records one LlmCall, purpose NUDGE, and the text is nowhere in the database", async () => {
    await connect();
    const { note, thread } = await awaitingNote(daysAgo(8));
    const TEXT = "Oi, Tomás! Conseguiu ver a proposta revisada que enviei no dia 02/12?";
    const adapter = createFakeAdapter([JSON.stringify({ text: TEXT })]);
    const box = createSecretBox(
      createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"),
    );
    const { d } = deps({
      // The real path: the user's connection, the gateway and its LlmCall recorder.
      generate: ((userId, input) =>
        generateForUser(userId, input, {
          db,
          box,
          now: () => NOW,
          log,
          generate: ((gatewayInput) =>
            generateJson(gatewayInput, {
              adapters: { OLLAMA: adapter },
              log,
              recordCall: llmCallRecorder(db),
            })) as typeof generateJson,
        })) as NudgeTextDeps["generate"],
    });
    expect(await writeNudgeText(userId, note.id, d)).toEqual({ ok: true, text: TEXT });

    const calls = await db.llmCall.findMany({ where: { userId } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ purpose: "NUDGE", threadId: thread.id, ok: true });
    const stored = JSON.stringify(
      await Promise.all([
        db.llmCall.findMany(),
        db.followUp.findMany({ include: { nudges: true } }),
        db.note.findMany(),
        db.thread.findMany(),
        db.feedbackEvent.findMany(),
      ]),
      (_key, value) => (typeof value === "bigint" ? String(value) : value),
    );
    expect(stored).not.toContain("Conseguiu ver");
  });

  it("doesn't call Gmail without a working AI", async () => {
    const { note } = await awaitingNote(daysAgo(8));
    const { d, getThread, generate } = deps();
    expect(await writeNudgeText(userId, note.id, d)).toEqual({ ok: false, reason: "no_llm" });
    expect(getThread).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it("answers failed when Gmail can't read the thread", async () => {
    await connect();
    const { note } = await awaitingNote(daysAgo(8));
    const { d } = deps({
      gmail: () => ({
        getThread: async () => {
          throw new GmailApiError("NOT_FOUND", "threads.get", 404);
        },
      }),
    });
    expect(await writeNudgeText(userId, note.id, d)).toEqual({ ok: false, reason: "failed" });
  });

  it("only for the user's own open Aguardando post-it", async () => {
    await connect();
    const done = await awaitingNote(daysAgo(8), { status: "DONE", outcome: "CLOSED_BY_USER" });
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    const theirs = await awaitingNote(daysAgo(8), { owner: other });
    const { d, getThread } = deps();
    for (const { note } of [done, theirs]) {
      expect(await writeNudgeText(userId, note.id, d)).toEqual({ ok: false, reason: "not_found" });
    }
    expect(getThread).not.toHaveBeenCalled();
  });
});

describe("custom boards (req. 30)", () => {
  it("matches an Aguardando post-it like the others, naming who the user wrote to", async () => {
    const { thread } = await awaitingNote(daysAgo(3));
    const [candidate] = await loadMatchThreads(db, userId, NOW);
    expect(candidate).toMatchObject({
      threadId: thread.id,
      title: expect.stringMatching(/^Proposta/),
      from: "(the user wrote to) Tomás Ibarra <tomas@northwind.example>",
    });
  });

  it("shows a pinned one in any state, and hides it with the switch", async () => {
    const { note, thread } = await awaitingNote(daysAgo(1)); // still waiting
    const board = await db.customBoard.create({
      data: { userId, name: "Northwind", goal: "Tudo da Northwind", buildState: "READY" },
    });
    await db.customBoardPin.create({
      data: {
        boardId: board.id,
        threadId: thread.id,
        score: 0.9,
        promptVersion: "board-relevance.v1",
      },
    });
    const pinned = (show: boolean) =>
      loadBoardNotes(db, userId, board.id, daysAgo(7), false, show, { now: NOW });
    const [shown] = await pinned(true);
    expect(shown.id).toBe(note.id);
    expect(shown.awaiting?.state).toBe("WAITING");
    expect(await pinned(false)).toEqual([]);
  });
});
