import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runProcessThread, type ProcessThreadDeps } from "@/server/analysis/process-thread";
import type { ThreadAnalysis } from "@/server/analysis/thread-analysis";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { GmailApiError, type GmailThread } from "@/server/gmail/client";
import { saveThread } from "@/server/gmail/save-thread";
import { createLogger } from "@/server/log";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { saveConnection } from "@/server/llm/connection";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import { generateForUser } from "@/server/llm/user-llm";
import { message, part, USER_EMAIL } from "../fixtures/gmail-messages";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const NOW = new Date("2026-12-10T12:00:00Z");
const BODY = "Oi! Você confirma a reunião de sexta às 15h? Preciso saber até amanhã.";
let lines: string[];
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  lines = [];
  const user = await db.user.create({ data: { email: USER_EMAIL, settings: { create: {} } } });
  userId = user.id;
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

const log = () => createLogger({ level: "debug", sink: (line) => void lines.push(line) });

// ─── Gmail ──────────────────────────────────────────────────────────────────

function gmailMessage(
  id: string,
  opts: { date: string; from?: string; text?: string; attachment?: string; labels?: string[] },
) {
  const body = part("text/plain", { text: opts.text ?? BODY });
  const payload = opts.attachment
    ? part("multipart/mixed", {
        parts: [body, part("application/pdf", { filename: opts.attachment, attachmentId: "a1" })],
      })
    : body;
  return {
    ...message({
      id,
      threadId: "t1",
      labelIds: opts.labels ?? ["INBOX"],
      internalDate: String(Date.parse(opts.date)),
      headers: {
        From: opts.from ?? "Ana Souza <ana@empresa.com.br>",
        To: USER_EMAIL,
        Subject: "Reunião de sexta",
      },
      payload,
    }),
    historyId: "1010",
  };
}

const fullThread = (messages = [gmailMessage("m1", { date: "2026-12-09T13:00:00Z" })]) =>
  ({ id: "t1", historyId: "1010", messages }) satisfies GmailThread;

/** Saves the thread headers-only, as sync does, and returns Pinbox's thread id. */
async function syncedThread(thread: GmailThread = fullThread()) {
  const headersOnly = {
    ...thread,
    messages: (thread.messages ?? []).map((m) => ({
      ...m,
      payload: { ...m.payload, parts: undefined },
    })),
  };
  const result = await saveThread(db, userId, USER_EMAIL, headersOnly, { hasParts: false });
  if (!result.saved) throw new Error("not saved");
  return result.threadId;
}

// ─── LLM ────────────────────────────────────────────────────────────────────

const answer = (change: Partial<ThreadAnalysis> = {}): ThreadAnalysis => ({
  category: "needs_reply",
  skip_reason: null,
  title: "Ana pede confirmação da reunião de sexta",
  summary: "Ana quer saber se você confirma a reunião de sexta às 15h, até amanhã.",
  task: null,
  action_kind: null,
  due_date: "2026-12-11",
  waiting_on_you: [{ text: "Confirmar a reunião de sexta", asked_on: "2026-12-09" }],
  key_dates: [{ date: "2026-12-12", label: "Reunião" }],
  timeline: [
    { from: "Ana Souza", date: "2026-12-09", gist: "Pergunta se a reunião está mantida." },
  ],
  why_flagged: ["Ana fez uma pergunta direta a você"],
  companies: [{ email: "ana@empresa.com.br", company: "Empresa" }],
  ...change,
});

async function connectLlm() {
  const adapter = createFakeAdapter([JSON.stringify({ ok: true })]);
  await saveConnection(
    userId,
    { provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: "sk-ant-api03-FAKE-1234" },
    {
      db,
      box,
      generate: (input) => generateJson(input, { adapters: { ANTHROPIC: adapter }, log: log() }),
      allowPrivateHosts: false,
      now: () => NOW,
      log: log(),
    },
  );
}

function deps(options: { replies?: FakeReply[]; thread?: GmailThread; gmailError?: Error }) {
  const adapter = createFakeAdapter(options.replies ?? [JSON.stringify(answer())]);
  const getThread = vi.fn(async () => {
    if (options.gmailError) throw options.gmailError;
    return options.thread ?? fullThread();
  });
  const d: ProcessThreadDeps = {
    db,
    gmail: () => ({ getThread }),
    generate: (uid, input) =>
      generateForUser(uid, input, {
        db,
        box,
        generate: (i) => generateJson(i, { adapters: { ANTHROPIC: adapter }, log: log() }),
        now: () => NOW,
        log: log(),
      }),
    now: () => NOW,
    log: log(),
  };
  return { deps: d, adapter, getThread };
}

const noteOf = (threadId: string) => db.note.findUnique({ where: { threadId } });
const threadOf = (threadId: string) => db.thread.findUniqueOrThrow({ where: { id: threadId } });

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("process-thread (PRD req. 15–21)", () => {
  it("analyzes the thread and writes its note", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d, adapter, getThread } = deps({});

    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "done",
      category: "NEEDS_REPLY",
      reopened: false,
    });

    expect(getThread).toHaveBeenCalledWith("t1", { format: "full" });
    const request = adapter.calls[0].request;
    expect(request.schemaName).toBe("thread_analysis");
    expect(request.prompt).toContain(BODY); // the body reached the LLM…
    expect(request.system).toContain("Brazilian Portuguese");

    expect(await noteOf(threadId)).toMatchObject({
      userId,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      skipReason: null,
      title: "Ana pede confirmação da reunião de sexta",
      dueDate: new Date("2026-12-11T00:00:00Z"),
      status: "OPEN",
      promptVersion: "classify-thread.v2",
      llmProvider: "ANTHROPIC",
      llmModel: "fake-model",
      sortAt: new Date("2026-12-09T13:00:00Z"),
      output: {
        waiting_on_you: answer().waiting_on_you,
        key_dates: answer().key_dates,
        timeline: answer().timeline,
        why_flagged: answer().why_flagged,
        companies: answer().companies,
      },
    });
    expect(await threadOf(threadId)).toMatchObject({
      analysisState: "DONE",
      analyzedHistoryId: 1010n,
      analysisAttempts: 1,
    });
  });

  it("stores the conversation's length before any cut, and the card's (PRD 0002 req. 28)", async () => {
    await connectLlm();
    // A second, very long message: the per-message cap (D19) cuts what the LLM sees.
    const long = "Uma frase do contrato. ".repeat(1000);
    const thread = fullThread([
      gmailMessage("m1", { date: "2026-12-08T13:00:00Z" }),
      gmailMessage("m2", { date: "2026-12-09T13:00:00Z", text: long }),
    ]);
    const threadId = await syncedThread(thread);
    const { deps: d, adapter } = deps({ thread });
    await runProcessThread(userId, threadId, d);
    const note = await noteOf(threadId);
    expect(note!.threadChars).toBe(BODY.length + long.trim().length);
    expect(adapter.calls[0].request.prompt.length).toBeLessThan(note!.threadChars);
    const a = answer();
    expect(note!.cardChars).toBe(a.title.length + a.summary.length);
  });

  it("never stores or logs a body", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    const dump = JSON.stringify(
      await Promise.all([db.thread.findMany(), db.messageMeta.findMany()]),
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    );
    expect(dump).not.toContain("confirma a reunião de sexta às 15h");
    expect(lines.join("\n")).not.toMatch(/confirma a reunião|Ana pede|ana@empresa/);
    expect(lines.join("\n")).toContain("thread analyzed");
  });

  it("fills in the attachment names the headers-only sync couldn't see", async () => {
    await connectLlm();
    const thread = fullThread([
      gmailMessage("m1", { date: "2026-12-09T13:00:00Z", attachment: "contrato.pdf" }),
    ]);
    const threadId = await syncedThread(thread);
    expect((await db.messageMeta.findFirstOrThrow()).attachmentNames).toEqual([]);
    await runProcessThread(userId, threadId, deps({ thread }).deps);
    expect((await db.messageMeta.findFirstOrThrow()).attachmentNames).toEqual(["contrato.pdf"]);
  });

  it("stores task and action kind for Needs action, and the skip reason for Skipped", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(
      userId,
      threadId,
      deps({
        replies: [
          JSON.stringify(
            answer({ category: "needs_action", task: "assinar o contrato", action_kind: "sign" }),
          ),
        ],
      }).deps,
    );
    expect(await noteOf(threadId)).toMatchObject({
      category: "NEEDS_ACTION",
      task: "assinar o contrato",
      actionKind: "SIGN",
    });

    // New activity, new answer: a newsletter.
    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    const newer = fullThread([
      { ...gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }), historyId: "1020" },
    ]);
    await runProcessThread(
      userId,
      threadId,
      deps({
        thread: { ...newer, historyId: "1020" },
        replies: [
          JSON.stringify(answer({ category: "skipped", skip_reason: "newsletter", task: "x" })),
        ],
      }).deps,
    );
    expect(await noteOf(threadId)).toMatchObject({
      category: "SKIPPED",
      skipReason: "NEWSLETTER",
      llmSkipReason: "NEWSLETTER",
      task: null,
      actionKind: null,
    });
  });

  it("applies the Settings switches (D13)", async () => {
    await connectLlm();
    await db.settings.update({
      where: { userId },
      data: { showNeedsReply: false, showNewsletters: true },
    });
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    expect(await noteOf(threadId)).toMatchObject({
      llmCategory: "NEEDS_REPLY",
      llmSkipReason: null,
      category: "SKIPPED",
      skipReason: "OTHER",
    });
  });

  it("writes in the AI language from Settings (PRD req. 20)", async () => {
    await connectLlm();
    await db.settings.update({ where: { userId }, data: { aiLanguage: "ES" } });
    const threadId = await syncedThread();
    const { deps: d, adapter } = deps({});
    await runProcessThread(userId, threadId, d);
    expect(adapter.calls[0].request.system).toContain("in Spanish, whatever the language");
  });

  it("retries an invalid answer once, then shows the gray fallback note (PRD req. 19)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d, adapter } = deps({
      replies: ["not json", JSON.stringify({ ...answer(), title: "x".repeat(61) })],
    });
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({ status: "fallback" });
    expect(adapter.calls).toHaveLength(2);
    expect(await noteOf(threadId)).toMatchObject({
      category: "GOOD_TO_KNOW",
      title: "Reunião de sexta",
      summary: "Não foi possível resumir",
      output: null,
      promptVersion: "classify-thread.v2",
      status: "OPEN",
      // No reading saved (PRD 0002 req. 34); the card is the subject and the summary.
      threadChars: 0,
      cardChars: "Reunião de sexta".length + "Não foi possível resumir".length,
    });
    expect(await threadOf(threadId)).toMatchObject({
      analysisState: "FAILED",
      analyzedHistoryId: 1010n,
    });
  });

  it("a later good answer replaces the fallback", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({ replies: ["no", "no"] }).deps);
    await db.thread.update({
      where: { id: threadId },
      data: { analysisState: "PENDING", analyzedHistoryId: null },
    });
    await runProcessThread(userId, threadId, deps({}).deps);
    expect(await noteOf(threadId)).toMatchObject({
      category: "NEEDS_REPLY",
      title: "Ana pede confirmação da reunião de sexta",
    });
    expect((await noteOf(threadId))!.output).not.toBeNull();
  });

  it("waits, without calling the LLM, when none is connected", async () => {
    const threadId = await syncedThread();
    const { deps: d, adapter, getThread } = deps({});
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "skipped",
      reason: "no_llm",
    });
    expect(adapter.calls).toHaveLength(0);
    expect(getThread).not.toHaveBeenCalled(); // no Gmail quota spent (5.4)
    expect(await noteOf(threadId)).toBeNull();
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
  });

  it("leaves a thread older than 7 days pending, without Gmail or the LLM (D25)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await db.thread.update({
      where: { id: threadId },
      data: { lastMessageAt: new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000) },
    });
    const { deps: d, adapter, getThread } = deps({});
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "skipped",
      reason: "too_old",
    });
    expect(adapter.calls).toHaveLength(0);
    expect(getThread).not.toHaveBeenCalled();
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
  });

  it("checks the saved window when it runs: narrowed to 3 days, a 5-day-old thread waits (D39)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await db.thread.update({
      where: { id: threadId },
      data: { lastMessageAt: new Date(NOW.getTime() - 5 * 24 * 60 * 60 * 1000) },
    });
    await db.settings.upsert({
      where: { userId },
      update: { readWindowDays: 3 },
      create: { userId, readWindowDays: 3 },
    });
    const { deps: d, adapter } = deps({});
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "skipped",
      reason: "too_old",
    });
    expect(adapter.calls).toHaveLength(0);
  });

  it("waits when the key is rejected, and marks the connection Erro (3.8)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d } = deps({ replies: [new LlmError("AUTH", "bad key", { status: 401 })] });
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "skipped",
      reason: "no_llm",
    });
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
    expect((await db.llmConnection.findUniqueOrThrow({ where: { userId } })).status).toBe("ERROR");
  });

  it("throws on a temporary LLM failure so the queue retries", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d } = deps({ replies: [new LlmError("RATE_LIMITED", "busy", { status: 429 })] });
    await expect(runProcessThread(userId, threadId, d)).rejects.toMatchObject({
      kind: "RATE_LIMITED",
    });
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
  });

  it("removes a thread deleted in Gmail (D20)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d } = deps({ gmailError: new GmailApiError("NOT_FOUND", "threads.get", 404) });
    await expect(runProcessThread(userId, threadId, d)).resolves.toEqual({
      status: "skipped",
      reason: "removed",
    });
    expect(await db.thread.count()).toBe(0);
  });

  it("skips threads that are already analyzed, or not this user's", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    const again = deps({});
    await expect(runProcessThread(userId, threadId, again.deps)).resolves.toEqual({
      status: "skipped",
      reason: "not_pending",
    });
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await expect(runProcessThread(other.id, threadId, again.deps)).resolves.toEqual({
      status: "skipped",
      reason: "not_found",
    });
    expect(again.getThread).not.toHaveBeenCalled();
  });

  it("keeps a finished note finished, and reopens it when someone writes again", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    const doneAt = new Date("2026-12-09T20:00:00Z");
    await db.note.update({
      where: { threadId },
      data: { status: "DONE", statusChangedAt: doneAt },
    });

    // Re-analysis with no new inbound message (e.g. a label change): stays done.
    await db.thread.update({
      where: { id: threadId },
      data: { analysisState: "PENDING", analyzedHistoryId: null },
    });
    await runProcessThread(userId, threadId, deps({}).deps);
    expect((await noteOf(threadId))!.status).toBe("DONE");

    // Ana writes again after it was finished.
    const newer = fullThread([
      gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }),
      { ...gmailMessage("m2", { date: "2026-12-10T10:00:00Z" }), historyId: "1030" },
    ]);
    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    await expect(
      runProcessThread(userId, threadId, deps({ thread: { ...newer, historyId: "1030" } }).deps),
    ).resolves.toMatchObject({ status: "done", reopened: true });
    expect(await noteOf(threadId)).toMatchObject({ status: "OPEN", statusChangedAt: NOW });
  });

  it("leaves the thread PENDING when sync saw a newer version meanwhile", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d } = deps({
      replies: [
        async () => {
          // While the LLM thinks, sync saves a newer version of the thread.
          await db.thread.update({ where: { id: threadId }, data: { historyId: 2000n } });
          return JSON.stringify(answer());
        },
      ],
    });
    await runProcessThread(userId, threadId, d);
    expect(await noteOf(threadId)).not.toBeNull();
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
  });
});

// ─── Agenda events (PRD 0002 req. 41–44; task 8.3) ──────────────────────────

describe("process-thread: Agenda events", () => {
  const interview = {
    title: "Entrevista: etapa de system design",
    start: "2026-12-10T10:00",
    end: "2026-12-10T11:30",
    all_day: false,
    location: "Zoom (link no e-mail)",
    participants: ["Ana Souza"],
    status: "proposed" as const,
    reason: "A Ana propôs o horário e perguntou se você confirma.",
  };
  const lunch = {
    ...interview,
    title: "Almoço com a equipe",
    start: "2026-12-11T12:00",
    end: null,
  };
  const eventsOf = (threadId: string) =>
    db.calendarEvent.findMany({ where: { threadId }, orderBy: { start: "asc" } });

  async function analyzeAgain(threadId: string, version: number, reply: ThreadAnalysis) {
    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    const newer = fullThread([
      { ...gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }), historyId: String(version) },
    ]);
    return runProcessThread(
      userId,
      threadId,
      deps({ thread: { ...newer, historyId: String(version) }, replies: [JSON.stringify(reply)] })
        .deps,
    );
  }

  it("stores the extracted events in UTC and the due date as a deadline", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const reply = answer({ events: [interview, lunch] });
    await runProcessThread(userId, threadId, deps({ replies: [JSON.stringify(reply)] }).deps);

    const note = await noteOf(threadId);
    const events = await eventsOf(threadId);
    expect(
      events.map((e) => ({
        title: e.title,
        start: e.start.toISOString(),
        end: e.end.toISOString(),
        allDay: e.allDay,
        status: e.status,
        noteId: e.noteId,
        userId: e.userId,
      })),
    ).toEqual([
      // 10:00 in São Paulo.
      {
        title: "Entrevista: etapa de system design",
        start: "2026-12-10T13:00:00.000Z",
        end: "2026-12-10T14:30:00.000Z",
        allDay: false,
        status: "PROPOSED",
        noteId: note!.id,
        userId,
      },
      // due_date 2026-12-11 (req. 42).
      {
        title: "Ana pede confirmação da reunião de sexta",
        start: "2026-12-11T00:00:00.000Z",
        end: "2026-12-11T00:00:00.000Z",
        allDay: true,
        status: "DEADLINE",
        noteId: note!.id,
        userId,
      },
      {
        title: "Almoço com a equipe",
        start: "2026-12-11T15:00:00.000Z",
        end: "2026-12-11T16:00:00.000Z", // no end: one hour
        allDay: false,
        status: "PROPOSED",
        noteId: note!.id,
        userId,
      },
    ]);
    expect(events[0]).toMatchObject({
      location: "Zoom (link no e-mail)",
      participants: ["Ana Souza"],
      reason: "A Ana propôs o horário e perguntou se você confirma.",
      hidden: false,
    });
  });

  it("updates by (thread, start, title), removes what's gone, and keeps hidden events", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(
      userId,
      threadId,
      deps({ replies: [JSON.stringify(answer({ due_date: null, events: [interview, lunch] }))] })
        .deps,
    );
    const [first] = await eventsOf(threadId);
    // "Não é um compromisso" on the lunch.
    await db.calendarEvent.updateMany({
      where: { threadId, title: "Almoço com a equipe" },
      data: { hidden: true },
    });

    // The new answer confirms the interview and no longer mentions the lunch.
    await analyzeAgain(
      threadId,
      1020,
      answer({ due_date: null, events: [{ ...interview, status: "confirmed" }] }),
    );
    let events = await eventsOf(threadId);
    expect(events.map((e) => [e.title, e.status, e.hidden])).toEqual([
      ["Entrevista: etapa de system design", "CONFIRMED", false],
      ["Almoço com a equipe", "PROPOSED", true],
    ]);
    expect(events[0].id).toBe(first.id); // updated in place

    // The hidden lunch comes back in a later answer: it stays hidden (req. 51).
    await analyzeAgain(threadId, 1030, answer({ due_date: null, events: [interview, lunch] }));
    events = await eventsOf(threadId);
    expect(events.find((e) => e.title === "Almoço com a equipe")?.hidden).toBe(true);

    // Now the thread is skipped: its events go, except the hidden one (D48).
    await analyzeAgain(
      threadId,
      1040,
      answer({ category: "skipped", skip_reason: "newsletter", events: [interview] }),
    );
    events = await eventsOf(threadId);
    expect(events.map((e) => [e.title, e.hidden])).toEqual([["Almoço com a equipe", true]]);
  });

  it("leaves the events alone when the analysis fails", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(
      userId,
      threadId,
      deps({ replies: [JSON.stringify(answer({ events: [interview] }))] }).deps,
    );
    expect(await eventsOf(threadId)).toHaveLength(2);

    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    const newer = fullThread([
      { ...gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }), historyId: "1020" },
    ]);
    await expect(
      runProcessThread(
        userId,
        threadId,
        deps({ thread: { ...newer, historyId: "1020" }, replies: ["not json", "still not json"] })
          .deps,
      ),
    ).resolves.toEqual({ status: "fallback" });
    expect(await eventsOf(threadId)).toHaveLength(2);
  });
});

// ─── Time-saved ledger (PRD 0004 req. 2; D71–D74) ───────────────────────────

describe("process-thread: time-saved ledger", () => {
  const entriesOf = async (threadId: string) => {
    const note = await db.note.findUniqueOrThrow({ where: { threadId } });
    return db.timeSavedEntry.findMany({ where: { noteId: note.id }, orderBy: { day: "asc" } });
  };
  const again = (threadId: string) =>
    db.thread.update({
      where: { id: threadId },
      data: { analysisState: "PENDING", analyzedHistoryId: null },
    });
  const twoMessages = () =>
    fullThread([
      gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }),
      {
        ...gmailMessage("m2", { date: "2026-12-10T10:00:00Z", text: "Confirmo, até sexta!" }),
        historyId: "1030",
      },
    ]);

  it("the first analysis writes one entry for the whole thread, dated by its newest message", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);

    const note = (await noteOf(threadId))!;
    const entries = await entriesOf(threadId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      userId,
      day: new Date("2026-12-09T00:00:00Z"),
      newChars: note.threadChars,
      cardChars: note.cardChars,
      noTimeData: false,
    });
    expect(note.threadChars).toBeGreaterThan(0);
    expect(note.coveredUntil).toEqual(new Date("2026-12-09T13:00:00Z"));
  });

  it("a re-analysis with no new message writes nothing", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    await again(threadId);
    await runProcessThread(userId, threadId, deps({}).deps);
    expect(await entriesOf(threadId)).toHaveLength(1);
  });

  it("a new message adds an entry for it alone, on its own day", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    const newer = { ...twoMessages(), historyId: "1030" };
    await runProcessThread(userId, threadId, deps({ thread: newer }).deps);

    const note = (await noteOf(threadId))!;
    const [first, second] = await entriesOf(threadId);
    expect(second).toMatchObject({ day: new Date("2026-12-10T00:00:00Z"), noTimeData: false });
    // The two entries together are the whole conversation, each message once.
    expect(first.newChars + second.newChars).toBe(note.threadChars);
    expect(second.newChars).toBe("Confirmo, até sexta!".length);
    expect(second.cardChars).toBe(note.cardChars);
    expect(note.coveredUntil).toEqual(new Date("2026-12-10T10:00:00Z"));
  });

  it("a failed analysis writes one 'no time data' entry and doesn't move the marker (D74)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({ replies: ["no", "no"] }).deps);
    await again(threadId);
    await runProcessThread(userId, threadId, deps({ replies: ["no", "no"] }).deps);

    const entries = await entriesOf(threadId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ newChars: 0, noTimeData: true });
    expect((await noteOf(threadId))!.coveredUntil).toBeNull();
  });

  it("a good answer after a failure replaces the flagged entry and counts the thread once", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({ replies: ["no", "no"] }).deps);
    await again(threadId);
    await runProcessThread(userId, threadId, deps({}).deps);

    const note = (await noteOf(threadId))!;
    const entries = await entriesOf(threadId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ newChars: note.threadChars, noTimeData: false });
    expect(note.coveredUntil).toEqual(new Date("2026-12-09T13:00:00Z"));
  });

  it("dates the entry in the user's time zone (D73)", async () => {
    await connectLlm();
    await db.settings.update({ where: { userId }, data: { timeZone: "Asia/Tokyo" } });
    // 23:00 UTC on the 9th is already the 10th in Tokyo (and still the 9th in São Paulo).
    const late = fullThread([gmailMessage("m1", { date: "2026-12-09T23:00:00Z" })]);
    const threadId = await syncedThread(late);
    await runProcessThread(userId, threadId, deps({ thread: late }).deps);
    expect((await entriesOf(threadId))[0].day).toEqual(new Date("2026-12-10T00:00:00Z"));
  });
});
