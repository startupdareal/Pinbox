// PRD 0010 req. 12, 13, 16 (tasks-0010 3.1–3.3): with a feature off, every entry point
// refuses before any Gmail read, AI call or write. PRD §8: 0 locked actions reach the LLM.
// Detection keeps running (D235).

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FEATURE_LOCKED, type FeatureName } from "@/lib/features";
import { resetTestDb } from "./test-db";

const { db, current } = await vi.hoisted(async () => {
  const { createTestDb: make } = await import("./test-db");
  return { db: make(), current: { user: null as null | { id: string; email: string } } };
});

vi.mock("@/server/db", () => ({ getDb: () => db }));
vi.mock("@/server/auth/session", () => ({
  getCurrentUser: async () => current.user,
  requireUser: async () => {
    if (!current.user) throw new Error("UNAUTHORIZED");
    return current.user;
  },
  unauthorized: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn(), revalidatePath: vi.fn() }));
const enqueue = vi.fn();
vi.mock("@/server/jobs/queue", () => ({
  enqueue,
  getBoss: vi.fn(async () => ({ findJobs: vi.fn(async () => []), send: enqueue })),
}));

const { setFeature } = await import("@/server/account/features");
const { writeNudgeText } = await import("@/server/awaiting/nudge-text");
const { nudgeOffChannel } = await import("@/server/awaiting/off-channel");
const { openCycle } = await import("@/server/awaiting/cycle");
const { runSuggestBoards } = await import("@/server/boards/suggest");
const { writeNudge, markNudgedOffChannel } = await import("@/app/(app)/quadro/actions");
const suggestActions = await import("@/app/(app)/quadro/suggest-actions");
const { GET } = await import("@/app/api/board-suggestions/route");
const { POST: SEEN } = await import("@/app/api/board-suggestions/seen/route");
const { log } = await import("@/server/log");

const NOW = new Date("2026-12-10T15:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const BATCH = "0193c0de-0000-7000-8000-000000000009";
const staffMemberId = "0193b4b0-0000-7000-8000-000000000001";

let userId: string;
let noteId: string;
let threadId: string;
let pendingId: string;
let acceptedId: string;
let seq = 0;

async function thread(data: { category: "AWAITING_REPLY" | "NEEDS_REPLY" }) {
  seq += 1;
  const t = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: "s",
      messageCount: 1,
      firstMessageAt: daysAgo(3),
      lastMessageAt: daysAgo(3),
    },
  });
  const note = await db.note.create({
    data: {
      userId,
      threadId: t.id,
      llmCategory: data.category,
      category: data.category,
      status: "OPEN",
      title: "t",
      summary: "s",
      sortAt: daysAgo(3),
    },
  });
  return { threadId: t.id, noteId: note.id };
}

function suggestion(position: number, data: { status: "PENDING" | "ACCEPTED"; boardId?: string }) {
  return db.boardSuggestion.create({
    data: {
      userId,
      batchId: BATCH,
      position,
      name: `Tema ${position}`,
      goal: "Acompanhar o tema de perto",
      about: "Sobre o tema",
      noteCount: 2,
      promptVersion: "board-suggest.v1",
      status: data.status,
      answeredAt: data.status === "ACCEPTED" ? NOW : null,
      boardId: data.boardId ?? null,
    },
  });
}

beforeEach(async () => {
  await resetTestDb(db);
  vi.clearAllMocks();
  const user = await db.user.create({
    data: {
      email: "rafael@exemplo.com",
      settings: { create: { timeZone: "America/Sao_Paulo", followUpAfterBusinessDays: 3 } },
    },
  });
  userId = user.id;
  current.user = { id: user.id, email: user.email };
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: "g-1",
      email: user.email,
      scope: "openid https://www.googleapis.com/auth/gmail.readonly",
      historyId: 1000n,
      firstSyncCompletedAt: NOW,
    },
  });
  await db.llmConnection.create({
    data: { userId, provider: "OLLAMA", model: "llama3.1", status: "CONNECTED" },
  });
  ({ noteId, threadId } = await thread({ category: "AWAITING_REPLY" }));
  await db.followUp.create({
    data: {
      userId,
      noteId,
      threadId,
      sentAt: daysAgo(8),
      waitFor: "w",
      recipientEmail: "tomas@northwind.example",
      dueAt: daysAgo(3),
    },
  });
  for (let i = 0; i < 5; i += 1) await thread({ category: "NEEDS_REPLY" });
  pendingId = (await suggestion(1, { status: "PENDING" })).id;
  const board = await db.customBoard.create({
    data: { userId, name: "Tema 2", goal: "g", source: "SUGGESTED", buildState: "READY" },
  });
  acceptedId = (await suggestion(2, { status: "ACCEPTED", boardId: board.id })).id;
});
afterAll(() => db.$disconnect());

const off = (feature: FeatureName) =>
  setFeature(db, { userId, feature, enabled: false, staffMemberId });

/** Everything a locked call could touch, in a comparable form. */
async function snapshot() {
  const [llmCalls, nudges, followUps, suggestions, boards, notes] = await Promise.all([
    db.llmCall.count(),
    db.followUpNudge.count(),
    db.followUp.findMany({ orderBy: { id: "asc" } }),
    db.boardSuggestion.findMany({ orderBy: { id: "asc" } }),
    db.customBoard.findMany({ orderBy: { id: "asc" } }),
    db.note.findMany({ orderBy: { id: "asc" }, select: { id: true, status: true } }),
  ]);
  return { llmCalls, nudges, followUps, suggestions, boards, notes };
}

describe("Cobrança de resposta off (req. 12)", () => {
  it("writeNudgeText refuses before Gmail and the AI; nothing is written", async () => {
    await off("FOLLOW_UP_NUDGE");
    const before = await snapshot();
    const getThread = vi.fn();
    const generate = vi.fn();
    const result = await writeNudgeText(userId, noteId, {
      db,
      gmail: () => ({ getThread }),
      generate: generate as never,
      now: () => NOW,
      log,
    });
    expect(result).toEqual({ ok: false, error: FEATURE_LOCKED });
    expect(getThread).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it("nudgeOffChannel and both actions refuse; nothing is written", async () => {
    await off("FOLLOW_UP_NUDGE");
    const before = await snapshot();
    expect(await nudgeOffChannel(db, userId, noteId, NOW)).toEqual({
      ok: false,
      error: FEATURE_LOCKED,
    });
    expect(await writeNudge(noteId)).toEqual({ ok: false, error: FEATURE_LOCKED });
    expect(await markNudgedOffChannel(noteId)).toEqual({ ok: false, error: FEATURE_LOCKED });
    expect(await snapshot()).toEqual(before);
  });

  it("only locks its own feature: off-channel works when suggestions are off", async () => {
    await off("BOARD_SUGGESTIONS");
    expect(await nudgeOffChannel(db, userId, noteId, NOW)).toMatchObject({ ok: true });
  });

  it("detection keeps running: sync still opens a cycle (D235)", async () => {
    await off("FOLLOW_UP_NUDGE");
    const fresh = await thread({ category: "AWAITING_REPLY" });
    await db.$transaction((tx) =>
      openCycle(tx, {
        userId,
        noteId: fresh.noteId,
        threadId: fresh.threadId,
        facts: {
          sentAt: daysAgo(5),
          nudges: [],
          autoReplyAt: null,
          bouncedAt: null,
          recipientEmail: "ana@exemplo.com",
          recipientHeaderName: "Ana",
        },
        waitFor: "w",
        recipient: null,
        followUpAfterBusinessDays: 3,
        timeZone: "America/Sao_Paulo",
        now: NOW,
      }),
    );
    expect(await db.followUp.count({ where: { noteId: fresh.noteId } })).toBe(1);
  });
});

describe("Sugestão de quadros off (req. 16, D240)", () => {
  it("every action refuses with FEATURE_LOCKED; no batch, job or answer", async () => {
    await off("BOARD_SUGGESTIONS");
    const before = await snapshot();
    expect(await suggestActions.requestBoardSuggestions()).toEqual({
      state: "locked",
      error: FEATURE_LOCKED,
    });
    const locked = { ok: false, error: FEATURE_LOCKED };
    expect(await suggestActions.acceptBoardSuggestion(pendingId)).toEqual(locked);
    expect(await suggestActions.dismissBoardSuggestion(pendingId)).toEqual(locked);
    expect(await suggestActions.undoBoardSuggestion(acceptedId)).toEqual(locked);
    expect(enqueue).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it("the poll and seen are 403 FEATURE_LOCKED; shownAt stays empty", async () => {
    await off("BOARD_SUGGESTIONS");
    const before = await snapshot();
    const poll = await GET(
      new NextRequest(`http://localhost/api/board-suggestions?batch=${BATCH}`),
    );
    expect(poll.status).toBe(403);
    expect(await poll.json()).toEqual({ error: FEATURE_LOCKED });
    const seen = await SEEN(
      new Request("http://localhost/api/board-suggestions/seen", {
        method: "POST",
        body: JSON.stringify({ ids: [pendingId] }),
      }),
    );
    expect(seen.status).toBe(403);
    expect(await snapshot()).toEqual(before);
  });

  it("the job drops a batch requested before the switch, without an AI call", async () => {
    await off("BOARD_SUGGESTIONS");
    const before = await snapshot();
    const generate = vi.fn();
    const result = await runSuggestBoards(userId, "0193c0de-0000-7000-8000-00000000000a", {
      db,
      generate: generate as never,
      now: () => NOW,
      log,
    });
    expect(result).toEqual({ status: FEATURE_LOCKED });
    expect(generate).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it("only locks its own feature: dismiss works when the follow-up is off", async () => {
    await off("FOLLOW_UP_NUDGE");
    expect(await suggestActions.dismissBoardSuggestion(pendingId)).toEqual({ ok: true });
  });
});
