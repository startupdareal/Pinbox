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
      promptVersion: "classify-thread.v1",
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
      promptVersion: "classify-thread.v1",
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
