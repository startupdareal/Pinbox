import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisState, NoteCategory } from "@/generated/prisma/enums";
import { GoogleReconnectRequired } from "@/server/auth/google-tokens";
import { cleanMessage } from "@/server/gmail/clean";
import { GmailApiError, type GmailThread } from "@/server/gmail/client";
import { visibleMessages } from "@/server/gmail/save-thread";
import { measureNoteChars, type MeasureCharsDeps } from "@/server/notes/measure-chars";
import { message, part, USER_EMAIL } from "../fixtures/gmail-messages";
import { createTestDb, resetTestDb } from "./test-db";

// D70: measure, once, the conversations of notes made before v2 (threadChars = 0, D35),
// read-only from Gmail, storing only the count.

const db = createTestDb();
const at = new Date("2026-12-09T12:00:00Z");
const BODY = "Oi! Você confirma a reunião de sexta às 15h? Preciso saber até amanhã.";
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  seq = 0;
  userId = (await db.user.create({ data: { email: USER_EMAIL } })).id;
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: "g-1",
      email: USER_EMAIL,
      scope: "openid https://www.googleapis.com/auth/gmail.readonly",
    },
  });
});
afterAll(() => db.$disconnect());

function gmailThread(id: string, texts: string[] = [BODY]): GmailThread {
  return {
    id,
    historyId: "1010",
    messages: texts.map((text, i) =>
      message({
        id: `${id}-m${i}`,
        threadId: id,
        labelIds: ["INBOX"],
        internalDate: String(at.getTime() + i * 60_000),
        headers: { From: "Ana Souza <ana@empresa.com.br>", To: USER_EMAIL, Subject: "Reunião" },
        payload: part("text/plain", { text }),
      }),
    ),
  };
}

/** What process-thread would have stored for this thread. */
const expectedChars = (thread: GmailThread) =>
  visibleMessages(thread, USER_EMAIL)
    .map(cleanMessage)
    .reduce((sum, m) => sum + m.fullChars, 0);

async function note(
  opts: {
    threadChars?: number;
    category?: NoteCategory;
    analysisState?: AnalysisState;
    owner?: string;
  } = {},
) {
  seq += 1;
  const thread = await db.thread.create({
    data: {
      userId: opts.owner ?? userId,
      gmailThreadId: `t${seq}`,
      subject: "Reunião",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
      analysisState: opts.analysisState ?? "DONE",
    },
  });
  return db.note.create({
    data: {
      userId: opts.owner ?? userId,
      threadId: thread.id,
      llmCategory: opts.category ?? "NEEDS_REPLY",
      category: opts.category ?? "NEEDS_REPLY",
      title: "Ana pede confirmação",
      summary: "Ana quer saber se você confirma a reunião.",
      sortAt: at,
      threadChars: opts.threadChars ?? 0,
      cardChars: 60,
    },
  });
}

function fakeGmail(threads: Record<string, GmailThread | Error> = {}) {
  const getThread = vi.fn(async (id: string) => {
    const found = threads[id] ?? gmailThread(id);
    if (found instanceof Error) throw found;
    return found;
  });
  const deps: MeasureCharsDeps = { db, gmail: () => ({ getThread }) };
  return { getThread, deps };
}

describe("measureNoteChars (D70)", () => {
  it("measures a pre-v2 post-it and a pre-v2 skipped email as process-thread would", async () => {
    const reply = await note();
    const skipped = await note({ category: "SKIPPED" });
    const threads = {
      t1: gmailThread("t1", [BODY, "Confirmo, até sexta."]),
      t2: gmailThread("t2", ["Sua newsletter da semana. ".repeat(40)]),
    };
    const { getThread, deps } = fakeGmail(threads);

    const result = await measureNoteChars(deps);
    expect(result).toEqual({ measured: 2, empty: 0, gone: 0, needsReconnect: 0, failed: 0 });
    expect(getThread).toHaveBeenCalledWith("t1", { format: "full" });

    const after = await db.note.findMany({ orderBy: { createdAt: "asc" } });
    expect(after.find((n) => n.id === reply.id)!.threadChars).toBe(expectedChars(threads.t1));
    expect(after.find((n) => n.id === skipped.id)!.threadChars).toBe(expectedChars(threads.t2));
    expect(expectedChars(threads.t1)).toBeGreaterThan(BODY.length);
  });

  it("changes nothing but threadChars: no text, no status, no card", async () => {
    const before = await note();
    const { deps } = fakeGmail();
    await measureNoteChars(deps);
    const after = await db.note.findUniqueOrThrow({ where: { id: before.id } });
    expect({ ...after, threadChars: 0, updatedAt: before.updatedAt }).toEqual(before);
    expect(after.threadChars).toBeGreaterThan(0);
  });

  it("leaves measured notes and failed analyses alone, without fetching them", async () => {
    await note({ threadChars: 4200 }); // already measured
    await note({ analysisState: "FAILED" }); // the gray fallback note counts 0 (req. 34)
    await note({ analysisState: "PENDING" }); // the worker will measure it when it analyses
    const { getThread, deps } = fakeGmail();

    expect(await measureNoteChars(deps)).toEqual({
      measured: 0,
      empty: 0,
      gone: 0,
      needsReconnect: 0,
      failed: 0,
    });
    expect(getThread).not.toHaveBeenCalled();
    const chars = (await db.note.findMany({ orderBy: { createdAt: "asc" } })).map(
      (n) => n.threadChars,
    );
    expect(chars).toEqual([4200, 0, 0]);
  });

  it("is safe to run again: the second run fetches nothing", async () => {
    await note();
    const first = fakeGmail();
    await measureNoteChars(first.deps);
    const second = fakeGmail();
    expect((await measureNoteChars(second.deps)).measured).toBe(0);
    expect(second.getThread).not.toHaveBeenCalled();
  });

  it("counts threads that are gone, empty or failing, and keeps going", async () => {
    await note(); // t1: gone
    await note(); // t2: every message trashed
    await note(); // t3: a server error
    await note(); // t4: fine
    const trashed = gmailThread("t2");
    trashed.messages = trashed.messages!.map((m) => ({ ...m, labelIds: ["TRASH"] }));
    const { deps } = fakeGmail({
      t1: new GmailApiError("NOT_FOUND", "threads.get", 404),
      t2: trashed,
      t3: new GmailApiError("UNAVAILABLE", "threads.get", 500),
    });

    expect(await measureNoteChars(deps)).toEqual({
      measured: 1,
      empty: 1,
      gone: 1,
      needsReconnect: 0,
      failed: 1,
    });
  });

  it("skips an account that must sign in again, and stops when Google says so mid-run", async () => {
    await note();
    await note();
    await note();
    const { getThread, deps } = fakeGmail({
      t1: new GoogleReconnectRequired("NEEDS_RECONNECT"),
    });
    const result = await measureNoteChars(deps, { concurrency: 1 });
    expect(result.needsReconnect).toBe(3);
    expect(result.measured).toBe(0);
    expect(getThread).toHaveBeenCalledTimes(1);

    await db.googleAccount.update({ where: { userId }, data: { status: "NEEDS_RECONNECT" } });
    const again = fakeGmail();
    expect((await measureNoteChars(again.deps)).needsReconnect).toBe(3);
    expect(again.getThread).not.toHaveBeenCalled();
  });

  it("can run for one user only", async () => {
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    await db.googleAccount.create({
      data: { userId: other, googleSub: "g-2", email: "outra@exemplo.com", scope: "openid" },
    });
    await note();
    await note({ owner: other });
    const { deps } = fakeGmail();
    expect((await measureNoteChars(deps, { userId })).measured).toBe(1);
    const left = await db.note.count({ where: { threadChars: 0 } });
    expect(left).toBe(1);
  });
});
