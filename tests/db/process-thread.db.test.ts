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
import { gmailBounce, message, outOfOffice, part, USER_EMAIL } from "../fixtures/gmail-messages";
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
  opts: {
    date: string;
    from?: string;
    to?: string;
    text?: string;
    attachment?: string;
    labels?: string[];
  },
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
        To: opts.to ?? USER_EMAIL,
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
  const result = await saveThread(db, userId, USER_EMAIL, headersOnly, {
    hasParts: false,
    now: NOW,
  });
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
  wait_for: null,
  recipient: null,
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
      promptVersion: "classify-thread.v3",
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
      // PRD 0006, D147: when the analysis ended.
      analyzedAt: NOW,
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
      promptVersion: "classify-thread.v3",
      status: "OPEN",
      // No reading saved (PRD 0002 req. 34); the card is the subject and the summary.
      threadChars: 0,
      cardChars: "Reunião de sexta".length + "Não foi possível resumir".length,
    });
    expect(await threadOf(threadId)).toMatchObject({
      analysisState: "FAILED",
      analyzedHistoryId: 1010n,
      analyzedAt: NOW,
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

// ─── PRD 0005: the "Aguardando resposta" pre-filter (req. 6–7, D10 changed) ──────────

describe("threads of only the user's messages (PRD 0005 req. 6–7)", () => {
  const ME = `Você <${USER_EMAIL}>`;
  const sent = (to: string, date = "2026-12-09T13:00:00Z") =>
    fullThread([gmailMessage("m1", { date, from: ME, to, labels: ["SENT"] })]);

  it("queues one that passes the pre-filter for analysis", async () => {
    const threadId = await syncedThread(sent("Tomás Ibarra <tomas@northwind.example>"));
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
  });

  it.each([
    ["only to no-reply addresses", sent("noreply@banco.example")],
    ["to the user only", sent(USER_EMAIL)],
    ["outside the reading window", sent("tomas@northwind.example", "2026-11-30T13:00:00Z")],
  ])("makes no AI call for one %s", async (_label, thread) => {
    await connectLlm();
    const threadId = await syncedThread(thread);
    expect((await threadOf(threadId)).analysisState).toBe("NOT_NEEDED");

    const { deps: d, adapter, getThread } = deps({ thread });
    const calls = await db.llmCall.count();
    const result = await runProcessThread(userId, threadId, d);
    expect(result.status).toBe("skipped");
    expect(adapter.calls).toHaveLength(0);
    expect(getThread).not.toHaveBeenCalled();
    expect(await db.llmCall.count()).toBe(calls);
    expect(await noteOf(threadId)).toBeNull();
  });

  it("makes no AI call when the switch is off", async () => {
    await connectLlm();
    await db.settings.update({ where: { userId }, data: { showAwaitingReply: false } });
    const thread = sent("tomas@northwind.example");
    const threadId = await syncedThread(thread);
    expect((await threadOf(threadId)).analysisState).toBe("NOT_NEEDED");
    const { deps: d, adapter } = deps({ thread });
    await runProcessThread(userId, threadId, d);
    expect(adapter.calls).toHaveLength(0);
  });
});

// ─── PRD 0005: an awaiting_reply answer opens a cycle (req. 2, 8–10, D99, D106) ─────

describe("awaiting_reply results (PRD 0005 req. 8–10)", () => {
  const ME = `Você <${USER_EMAIL}>`;
  const TOMAS = "Tomás Ibarra <tomas@northwind.example>";
  const sentMsg = (id: string, date: string, version = "1010") => ({
    ...gmailMessage(id, { date, from: ME, to: TOMAS, labels: ["SENT"] }),
    historyId: version,
  });
  const awaitingAnswer = (change: Partial<ThreadAnalysis> = {}) =>
    answer({
      category: "awaiting_reply",
      title: "Proposta de renovação enviada à Northwind",
      summary: "Você mandou a proposta para o Tomás e perguntou se ele aprova o novo valor.",
      due_date: null,
      waiting_on_you: [],
      key_dates: [],
      wait_for: "aprovação da proposta",
      recipient: { name: "Tomás Ibarra", company: "Northwind" },
      ...change,
    });
  const cycles = () =>
    db.followUp.findMany({
      include: { nudges: { orderBy: { at: "asc" } } },
      orderBy: { sentAt: "asc" },
    });

  it("opens the cycle: dates, recipient, due in 3 business days; no time entry", async () => {
    await connectLlm();
    // Wednesday 9 Dec, 10:00 in São Paulo.
    const thread = fullThread([sentMsg("m1", "2026-12-09T13:00:00Z")]);
    const threadId = await syncedThread(thread);
    const { deps: d, adapter } = deps({ thread, replies: [JSON.stringify(awaitingAnswer())] });

    await expect(runProcessThread(userId, threadId, d)).resolves.toMatchObject({
      status: "done",
      category: "AWAITING_REPLY",
    });
    const request = adapter.calls[0].request;
    expect(request.system).toContain("so `awaiting_reply` is allowed");

    const note = await noteOf(threadId);
    expect(note).toMatchObject({
      category: "AWAITING_REPLY",
      llmCategory: "AWAITING_REPLY",
      status: "OPEN",
      title: "Proposta de renovação enviada à Northwind",
      // Req. 10: no reading saved, but these messages are covered.
      coveredUntil: new Date("2026-12-09T13:00:00Z"),
    });
    expect(await db.timeSavedEntry.count()).toBe(0);
    const [cycle] = await cycles();
    expect(cycle).toMatchObject({
      noteId: note!.id,
      threadId,
      sentAt: new Date("2026-12-09T13:00:00Z"),
      waitFor: "aprovação da proposta",
      recipientName: "Tomás Ibarra",
      recipientCompany: "Northwind",
      recipientEmail: "tomas@northwind.example",
      outcome: "OPEN",
      nudgesInThread: 0,
      lastNudgeAt: null,
      autoReplyAt: null,
      bouncedAt: null,
      // Wednesday + 3 business days = Monday 14 Dec, same local time.
      dueAt: new Date("2026-12-14T13:00:00Z"),
    });
  });

  it("starts at the first of several sends in a row; the rest are follow-ups (D99)", async () => {
    await connectLlm();
    const thread = fullThread([
      { ...gmailMessage("m0", { date: "2026-12-01T13:00:00Z" }), historyId: "1010" },
      sentMsg("m1", "2026-12-04T13:00:00Z"),
      sentMsg("m2", "2026-12-09T13:00:00Z"),
    ]);
    const threadId = await syncedThread(thread);
    await runProcessThread(
      userId,
      threadId,
      deps({ thread, replies: [JSON.stringify(awaitingAnswer())] }).deps,
    );
    const [cycle] = await cycles();
    expect(cycle).toMatchObject({
      sentAt: new Date("2026-12-04T13:00:00Z"),
      nudgesInThread: 1,
      nudgesOffChannel: 0,
      lastNudgeAt: new Date("2026-12-09T13:00:00Z"),
      dueAt: new Date("2026-12-14T13:00:00Z"),
    });
    expect(cycle.nudges.map((n) => [n.at, n.offChannel])).toEqual([
      [new Date("2026-12-09T13:00:00Z"), false],
    ]);
  });

  it("notes an out-of-office after the send, and a bounce makes it Não foi entregue (D100)", async () => {
    await connectLlm();
    const ooo = {
      ...outOfOffice,
      threadId: "t1",
      internalDate: String(Date.parse("2026-12-09T13:05:00Z")),
      historyId: "1010",
    };
    const thread = fullThread([sentMsg("m1", "2026-12-09T13:00:00Z"), ooo]);
    const threadId = await syncedThread(thread);
    await runProcessThread(
      userId,
      threadId,
      deps({ thread, replies: [JSON.stringify(awaitingAnswer())] }).deps,
    );
    expect((await cycles())[0]).toMatchObject({
      outcome: "OPEN",
      autoReplyAt: new Date("2026-12-09T13:05:00Z"),
    });

    const bounce = {
      ...gmailBounce,
      threadId: "t1",
      internalDate: String(Date.parse("2026-12-09T13:06:00Z")),
      historyId: "1020",
    };
    const newer = {
      ...fullThread([sentMsg("m1", "2026-12-09T13:00:00Z"), ooo, bounce]),
      historyId: "1020",
    };
    await db.thread.update({ where: { id: threadId }, data: { analysisState: "PENDING" } });
    await runProcessThread(
      userId,
      threadId,
      deps({ thread: newer, replies: [JSON.stringify(awaitingAnswer())] }).deps,
    );
    const all = await cycles();
    expect(all).toHaveLength(1); // the same cycle, refreshed
    expect(all[0]).toMatchObject({
      outcome: "BOUNCED",
      bouncedAt: new Date("2026-12-09T13:06:00Z"),
    });
  });

  it("falls back to the header name and the domain when the AI names no recipient (D98)", async () => {
    await connectLlm();
    const thread = fullThread([sentMsg("m1", "2026-12-09T13:00:00Z")]);
    const threadId = await syncedThread(thread);
    const reply = awaitingAnswer({ recipient: null });
    await runProcessThread(
      userId,
      threadId,
      deps({ thread, replies: [JSON.stringify(reply)] }).deps,
    );
    expect((await cycles())[0]).toMatchObject({
      recipientName: "Tomás Ibarra",
      recipientCompany: "Northwind",
    });
  });

  it("turns a Precisa responder note the user answered into Aguardando; its entries stay (D106, req. 10)", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    await runProcessThread(userId, threadId, deps({}).deps);
    const before = await db.timeSavedEntry.findMany();
    expect(before).toHaveLength(1);
    expect((await noteOf(threadId))!.category).toBe("NEEDS_REPLY");

    // The user replies with a question back; the reply waits for its analysis (D106).
    const newer = {
      ...fullThread([
        { ...gmailMessage("m1", { date: "2026-12-09T13:00:00Z" }), historyId: "1020" },
        sentMsg("m2", "2026-12-10T10:00:00Z", "1020"),
      ]),
      historyId: "1020",
    };
    await syncedThread(newer);
    expect((await threadOf(threadId)).analysisState).toBe("PENDING");
    await runProcessThread(
      userId,
      threadId,
      deps({ thread: newer, replies: [JSON.stringify(awaitingAnswer())] }).deps,
    );

    expect(await noteOf(threadId)).toMatchObject({
      category: "AWAITING_REPLY",
      status: "OPEN",
      coveredUntil: new Date("2026-12-10T10:00:00Z"),
    });
    expect(await db.timeSavedEntry.findMany()).toEqual(before);
    expect((await cycles())[0]).toMatchObject({ sentAt: new Date("2026-12-10T10:00:00Z") });
  });

  it("refuses awaiting_reply when the last message isn't the user's, like any invalid answer", async () => {
    await connectLlm();
    const threadId = await syncedThread();
    const { deps: d, adapter } = deps({
      replies: [JSON.stringify(awaitingAnswer()), JSON.stringify(answer())],
    });
    await expect(runProcessThread(userId, threadId, d)).resolves.toMatchObject({
      status: "done",
      category: "NEEDS_REPLY",
    });
    expect(adapter.calls).toHaveLength(2);
    expect(adapter.calls[0].request.system).toContain("never pick `awaiting_reply`");
    expect(await db.followUp.count()).toBe(0);
  });
});

// ─── PRD 0005: what sync does on an open cycle, and the reply's analysis (D101, D102) ──

describe("an open cycle meets new messages (PRD 0005 req. 14, 18–20, D101–D102)", () => {
  const ME = `Você <${USER_EMAIL}>`;
  const TOMAS = "Tomás Ibarra <tomas@northwind.example>";
  const sent = (id: string, date: string, version: string) => ({
    ...gmailMessage(id, { date, from: ME, to: TOMAS, labels: ["SENT"] }),
    historyId: version,
  });
  const fromTomas = (id: string, date: string, version: string) => ({
    ...gmailMessage(id, { date, from: TOMAS }),
    historyId: version,
  });
  const at = (date: string, v: string, m: typeof outOfOffice) => ({
    ...m,
    threadId: "t1",
    internalDate: String(Date.parse(date)),
    historyId: v,
  });
  const version = (v: string, ...messages: NonNullable<GmailThread["messages"]>): GmailThread => ({
    id: "t1",
    historyId: v,
    messages,
  });
  const awaitingReply = JSON.stringify(
    answer({
      category: "awaiting_reply",
      title: "Proposta enviada à Northwind",
      summary: "Você mandou a proposta para o Tomás e perguntou se ele aprova.",
      due_date: null,
      waiting_on_you: [],
      key_dates: [],
      wait_for: "aprovação da proposta",
      recipient: { name: "Tomás Ibarra", company: "Northwind" },
    }),
  );
  const cycle = () => db.followUp.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

  /** Wednesday 9 Dec 10:00 in São Paulo: the user's email, analyzed into a cycle. */
  async function openOne() {
    await connectLlm();
    const first = version("1010", sent("m1", "2026-12-09T13:00:00Z", "1010"));
    const threadId = await syncedThread(first);
    await runProcessThread(
      userId,
      threadId,
      deps({ thread: first, replies: [awaitingReply] }).deps,
    );
    expect((await threadOf(threadId)).analysisState).toBe("DONE");
    return threadId;
  }

  it("counts the user's new message as a follow-up, without asking the AI (req. 14)", async () => {
    const threadId = await openOne();
    const before = await noteOf(threadId);
    // Thursday 08:00 in São Paulo.
    const newer = version(
      "1020",
      sent("m1", "2026-12-09T13:00:00Z", "1020"),
      sent("m2", "2026-12-10T11:00:00Z", "1020"),
    );
    const result = await saveThread(db, userId, USER_EMAIL, newer, { hasParts: false, now: NOW });
    expect(result).toMatchObject({ saved: true, needsAnalysis: false });
    expect((await threadOf(threadId)).analysisState).toBe("DONE");
    expect(await cycle()).toMatchObject({
      outcome: "OPEN",
      nudgesInThread: 1,
      lastNudgeAt: new Date("2026-12-10T11:00:00Z"),
      // Thursday + 3 business days = Tuesday 15, 08:00 in São Paulo.
      dueAt: new Date("2026-12-15T11:00:00Z"),
    });
    expect(await noteOf(threadId)).toEqual(before); // the post-it stays as it was

    // Seeing the same messages again counts nothing twice.
    await saveThread(db, userId, USER_EMAIL, newer, { hasParts: false, now: NOW });
    expect((await cycle()).nudgesInThread).toBe(1);
  });

  it("notes an out-of-office and a bounce without the AI (req. 19–20)", async () => {
    const threadId = await openOne();
    const m1 = sent("m1", "2026-12-09T13:00:00Z", "1020");
    const ooo = at("2026-12-09T13:05:00Z", "1020", outOfOffice);
    await saveThread(db, userId, USER_EMAIL, version("1020", m1, ooo), {
      hasParts: false,
      now: NOW,
    });
    expect(await cycle()).toMatchObject({
      outcome: "OPEN",
      autoReplyAt: new Date("2026-12-09T13:05:00Z"),
    });
    const bounce = at("2026-12-09T13:06:00Z", "1030", gmailBounce);
    const result = await saveThread(db, userId, USER_EMAIL, version("1030", m1, ooo, bounce), {
      hasParts: false,
      now: NOW,
    });
    expect(result).toMatchObject({ needsAnalysis: false });
    expect(await cycle()).toMatchObject({
      outcome: "BOUNCED",
      bouncedAt: new Date("2026-12-09T13:06:00Z"),
    });
    expect((await threadOf(threadId)).analysisState).toBe("DONE");
  });

  it("after a bounce, the user's next message opens a new cycle through the analysis (req. 20)", async () => {
    const threadId = await openOne();
    const m1 = sent("m1", "2026-12-09T13:00:00Z", "1030");
    const bounce = at("2026-12-09T13:06:00Z", "1030", gmailBounce);
    await saveThread(db, userId, USER_EMAIL, version("1020", m1, bounce), {
      hasParts: false,
      now: NOW,
    });
    const resent = version("1030", m1, bounce, sent("m3", "2026-12-10T10:00:00Z", "1030"));
    const result = await saveThread(db, userId, USER_EMAIL, resent, { hasParts: false, now: NOW });
    expect(result).toMatchObject({ needsAnalysis: true });

    await runProcessThread(
      userId,
      threadId,
      deps({ thread: resent, replies: [awaitingReply] }).deps,
    );
    const cycles = await db.followUp.findMany({ orderBy: { sentAt: "asc" } });
    expect(cycles.map((c) => [c.sentAt, c.outcome, c.closedAt !== null])).toEqual([
      [new Date("2026-12-09T13:00:00Z"), "BOUNCED", true],
      [new Date("2026-12-10T10:00:00Z"), "OPEN", false],
    ]);
  });

  it("a reply that asks something takes the note over (req. 18)", async () => {
    const threadId = await openOne();
    const replied = version(
      "1020",
      sent("m1", "2026-12-09T13:00:00Z", "1020"),
      fromTomas("m2", "2026-12-10T10:00:00Z", "1020"),
    );
    const result = await saveThread(db, userId, USER_EMAIL, replied, { hasParts: false, now: NOW });
    expect(result).toMatchObject({ needsAnalysis: true });
    expect(await cycle()).toMatchObject({
      outcome: "ANSWERED",
      answeredAt: new Date("2026-12-10T10:00:00Z"),
    });

    await runProcessThread(userId, threadId, deps({ thread: replied }).deps); // needs_reply
    expect(await noteOf(threadId)).toMatchObject({ category: "NEEDS_REPLY", status: "OPEN" });
    expect((await cycle()).outcome).toBe("ANSWERED");
  });

  it("a reply with no board category closes the post-it as Respondido (D102)", async () => {
    const threadId = await openOne();
    const replied = version(
      "1020",
      sent("m1", "2026-12-09T13:00:00Z", "1020"),
      fromTomas("m2", "2026-12-10T10:00:00Z", "1020"),
    );
    await saveThread(db, userId, USER_EMAIL, replied, { hasParts: false, now: NOW });
    const thanks = answer({
      category: "skipped",
      skip_reason: "other",
      title: "Tomás agradece",
      summary: "Tomás só agradeceu.",
      due_date: null,
      waiting_on_you: [],
      key_dates: [],
    });
    await expect(
      runProcessThread(
        userId,
        threadId,
        deps({ thread: replied, replies: [JSON.stringify(thanks)] }).deps,
      ),
    ).resolves.toMatchObject({ status: "done", category: "AWAITING_REPLY" });
    expect(await noteOf(threadId)).toMatchObject({
      category: "AWAITING_REPLY",
      llmCategory: "SKIPPED",
      status: "DONE",
      statusChangedAt: NOW,
      title: "Proposta enviada à Northwind",
      summary: "Você mandou a proposta para o Tomás e perguntou se ele aprova.",
    });
    expect((await cycle()).outcome).toBe("ANSWERED");
  });
});
