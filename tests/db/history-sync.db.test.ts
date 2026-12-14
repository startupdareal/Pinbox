import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GmailApiError,
  type GmailClient,
  type GmailHistoryList,
  type GmailHistoryRecord,
  type GmailThread,
  type ListHistoryOptions,
} from "@/server/gmail/client";
import { FIRST_SYNC_QUERY } from "@/server/gmail/first-sync";
import { changedThreads, runHistorySync, type HistorySyncDeps } from "@/server/gmail/history-sync";
import { saveThread } from "@/server/gmail/save-thread";
import { createLogger } from "@/server/log";
import { message, part } from "../fixtures/gmail-messages";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const USER_EMAIL = "voce@exemplo.com.br";
let lines: string[];

beforeEach(async () => {
  await resetTestDb(db);
  lines = [];
});
afterAll(() => db.$disconnect());

// ---------------------------------------------------------------------------
// Fake mailbox

const day = (n: number) => String(Date.parse(`2026-12-${String(n).padStart(2, "0")}T12:00:00Z`));

function msg(
  id: string,
  threadId: string,
  opts: { date: number; from?: string; labels?: string[]; historyId?: string },
) {
  return {
    ...message({
      id,
      threadId,
      labelIds: opts.labels ?? ["INBOX"],
      internalDate: day(opts.date),
      headers: {
        From: opts.from ?? "Ana Souza <ana@empresa.com.br>",
        To: USER_EMAIL,
        Subject: `Assunto ${threadId}`,
      },
      payload: part("text/plain", {}),
    }),
    historyId: opts.historyId,
  };
}

const thread = (
  id: string,
  historyId: string,
  messages: ReturnType<typeof msg>[],
): GmailThread => ({
  id,
  historyId,
  messages,
});

const added = (id: string, threadId: string, historyId: string): GmailHistoryRecord => ({
  id: historyId,
  messagesAdded: [{ message: { id, threadId } }],
});
const labeled = (id: string, threadId: string, historyId: string): GmailHistoryRecord => ({
  id: historyId,
  labelsAdded: [{ message: { id, threadId }, labelIds: ["TRASH"] }],
});

function fakeGmail(options: {
  threads: Record<string, GmailThread>;
  history?: GmailHistoryList[];
  historyError?: GmailApiError;
  getThreadError?: GmailApiError;
}) {
  const pages = options.history ?? [{ history: [], historyId: "1000" }];
  return {
    getProfile: vi.fn(async () => ({ emailAddress: USER_EMAIL, historyId: "5000" })),
    listThreads: vi.fn(async () => ({
      threads: Object.values(options.threads).map((t) => ({ id: t.id, historyId: t.historyId })),
    })),
    getThread: vi.fn(async (id: string) => {
      if (options.getThreadError) throw options.getThreadError;
      const found = options.threads[id];
      if (!found) throw new GmailApiError("NOT_FOUND", "threads.get", 404);
      return found;
    }),
    listHistory: vi.fn(async ({ pageToken }: ListHistoryOptions) => {
      if (options.historyError) throw options.historyError;
      const index = pageToken ? Number(pageToken) : 0;
      return {
        ...pages[index],
        nextPageToken: index + 1 < pages.length ? String(index + 1) : undefined,
      };
    }),
  } satisfies Partial<GmailClient>;
}

/** A user whose first sync is done (historyId 1000), with threads t1 and t2 saved. */
async function syncedUser(threads: Record<string, GmailThread>) {
  const user = await db.user.create({ data: { email: USER_EMAIL } });
  await db.googleAccount.create({
    data: {
      userId: user.id,
      googleSub: "g-1",
      email: USER_EMAIL,
      scope: "openid https://www.googleapis.com/auth/gmail.readonly",
      historyId: 1000n,
      firstSyncCompletedAt: new Date("2026-12-01T00:00:00Z"),
    },
  });
  for (const t of Object.values(threads)) {
    await saveThread(db, user.id, USER_EMAIL, t, { hasParts: false });
  }
  return user.id;
}

const initial = () => ({
  t1: thread("t1", "900", [msg("m11", "t1", { date: 1 })]),
  t2: thread("t2", "910", [msg("m21", "t2", { date: 2 })]),
});

function deps(client: ReturnType<typeof fakeGmail>) {
  const queued: string[] = [];
  const d: HistorySyncDeps = {
    db,
    gmail: () => client,
    queueThread: async ({ threadId }) => void queued.push(threadId),
    now: () => new Date("2026-12-10T12:00:00Z"),
    log: createLogger({ level: "debug", sink: (line) => void lines.push(line) }),
  };
  return { deps: d, queued };
}

const gmailIdOf = async (id: string) =>
  (await db.thread.findUniqueOrThrow({ where: { id } })).gmailThreadId;
const account = (userId: string) => db.googleAccount.findUniqueOrThrow({ where: { userId } });

// ---------------------------------------------------------------------------

describe("changedThreads", () => {
  it("collects every thread named, and which got a new message", () => {
    const { all, withNewMessage, unhidden } = changedThreads([
      added("m1", "a", "1"),
      labeled("m2", "b", "2"),
      { id: "3", messages: [{ id: "m3", threadId: "c" }] },
      { id: "4", messagesDeleted: [{ message: { id: "m4", threadId: "d" } }] },
      { id: "5", labelsRemoved: [{ message: { id: "m5", threadId: "a" } }] },
      { id: "6", labelsRemoved: [{ message: { id: "m6", threadId: "e" }, labelIds: ["SPAM"] }] },
      { id: "7", labelsRemoved: [{ message: { id: "m7", threadId: "f" }, labelIds: ["UNREAD"] }] },
    ]);
    expect([...all].sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect([...withNewMessage]).toEqual(["a"]);
    expect([...unhidden]).toEqual(["e"]);
  });
});

describe("history sync", () => {
  it("records the user's follow-up on an open cycle and queues no analysis (PRD 0005 D101)", async () => {
    const ME = `Você <${USER_EMAIL}>`;
    const sentTo = (id: string, date: number, historyId?: string) => {
      const m = msg(id, "t1", { date, from: ME, labels: ["SENT"], historyId });
      const headers = m.payload!.headers!.map((h) =>
        h.name === "To" ? { ...h, value: "Ana Souza <ana@empresa.com.br>" } : h,
      );
      return { ...m, payload: { ...m.payload, headers } };
    };
    const threads = { t1: thread("t1", "900", [sentTo("m11", 1)]) };
    const userId = await syncedUser(threads);
    const t1 = await db.thread.findFirstOrThrow({ where: { gmailThreadId: "t1" } });
    await db.thread.update({ where: { id: t1.id }, data: { analysisState: "DONE" } });
    const note = await db.note.create({
      data: {
        userId,
        threadId: t1.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: "Proposta enviada",
        summary: "Você mandou a proposta.",
        sortAt: new Date("2026-12-01T12:00:00Z"),
      },
    });
    await db.followUp.create({
      data: {
        userId,
        noteId: note.id,
        threadId: t1.id,
        sentAt: new Date("2026-12-01T12:00:00Z"),
        waitFor: "aprovação",
        recipientEmail: "ana@empresa.com.br",
        dueAt: new Date("2026-12-04T12:00:00Z"),
      },
    });

    threads.t1 = thread("t1", "1010", [sentTo("m11", 1), sentTo("m12", 7, "1010")]);
    const client = fakeGmail({
      threads,
      history: [{ history: [added("m12", "t1", "1010")], historyId: "1015" }],
    });
    const { deps: d, queued } = deps(client);
    await expect(runHistorySync(userId, d)).resolves.toMatchObject({ saved: 1, queued: 0 });
    expect(queued).toEqual([]);
    expect(await db.followUp.findFirstOrThrow()).toMatchObject({
      nudgesInThread: 1,
      lastNudgeAt: new Date("2026-12-07T12:00:00Z"),
      // Monday 7 Dec, 09:00 in São Paulo, + 3 business days.
      dueAt: new Date("2026-12-10T12:00:00Z"),
    });
  });

  it("saves a new message in a known thread and a brand-new thread, then moves the historyId", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    threads.t1 = thread("t1", "1010", [
      msg("m11", "t1", { date: 1 }),
      msg("m12", "t1", { date: 5, from: `Você <${USER_EMAIL}>`, labels: ["SENT"] }),
    ]);
    const t3 = thread("t3", "1020", [msg("m31", "t3", { date: 6 })]);
    const client = fakeGmail({
      threads: { ...threads, t3 },
      history: [
        { history: [added("m12", "t1", "1010")], historyId: "1015" },
        { history: [added("m31", "t3", "1020")], historyId: "1030" },
      ],
    });
    const { deps: d, queued } = deps(client);

    await expect(runHistorySync(userId, d)).resolves.toEqual({
      status: "done",
      changed: 2,
      saved: 2,
      removed: 0,
      queued: 2,
      ignored: 0,
    });
    expect(client.listHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        startHistoryId: "1000",
        historyTypes: ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"],
      }),
    );
    expect(client.getThread).toHaveBeenCalledWith("t1", {
      format: "metadata",
      metadataHeaders: [
        "From",
        "To",
        "Cc",
        "Subject",
        "Date",
        "Auto-Submitted",
        "X-Autoreply",
        "X-Autorespond",
        "Precedence",
        "Content-Type",
      ],
    });

    const t1 = await db.thread.findFirstOrThrow({ where: { gmailThreadId: "t1" } });
    expect(t1).toMatchObject({ messageCount: 2, userReplied: true, historyId: 1010n });
    expect(await db.thread.count({ where: { gmailThreadId: "t3" } })).toBe(1);
    expect((await Promise.all(queued.map(gmailIdOf))).sort()).toEqual(["t1", "t3"]);
    expect(await account(userId)).toMatchObject({
      historyId: 1030n, // the newest historyId Gmail reported, across pages
      syncState: "IDLE",
      lastSyncedAt: new Date("2026-12-10T12:00:00Z"),
      lastSyncError: null,
    });
  });

  it("ignores label changes on threads Pinbox never imported", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    const client = fakeGmail({
      threads,
      history: [{ history: [labeled("old1", "ancient", "1001")], historyId: "1001" }],
    });
    await expect(runHistorySync(userId, deps(client).deps)).resolves.toMatchObject({
      changed: 1,
      saved: 0,
      ignored: 1,
    });
    expect(client.getThread).not.toHaveBeenCalled();
    expect(await db.thread.count()).toBe(2);
  });

  it("imports a thread Pinbox skipped while it was in spam, once it's marked not spam", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    // m41 arrived in spam (saved nothing then); now it's in the inbox.
    const t4 = thread("t4", "1003", [msg("m41", "t4", { date: 8 })]);
    const client = fakeGmail({
      threads: { ...threads, t4 },
      history: [
        {
          history: [
            {
              id: "1003",
              labelsRemoved: [{ message: { id: "m41", threadId: "t4" }, labelIds: ["SPAM"] }],
              labelsAdded: [{ message: { id: "m41", threadId: "t4" }, labelIds: ["INBOX"] }],
            },
          ],
          historyId: "1003",
        },
      ],
    });
    const { deps: d, queued } = deps(client);
    await expect(runHistorySync(userId, d)).resolves.toMatchObject({
      changed: 1,
      saved: 1,
      queued: 1,
      ignored: 0,
    });
    expect(await Promise.all(queued.map(gmailIdOf))).toEqual(["t4"]);
  });

  it("removes a thread that was deleted or moved to the trash (D20)", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    // t1 now lives in the trash; t2 was deleted for good.
    const trashed = thread("t1", "1005", [msg("m11", "t1", { date: 1, labels: ["TRASH"] })]);
    const client = fakeGmail({
      threads: { t1: trashed },
      history: [
        {
          history: [
            labeled("m11", "t1", "1005"),
            { id: "1006", messagesDeleted: [{ message: { id: "m21", threadId: "t2" } }] },
          ],
          historyId: "1006",
        },
      ],
    });
    await expect(runHistorySync(userId, deps(client).deps)).resolves.toMatchObject({
      removed: 2,
      saved: 0,
    });
    expect(await db.thread.count()).toBe(0);
    expect(await db.messageMeta.count()).toBe(0);
  });

  it("doesn't count drafts as messages", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    threads.t2 = thread("t2", "1002", [
      msg("m21", "t2", { date: 2 }),
      msg("d22", "t2", { date: 7, from: `Você <${USER_EMAIL}>`, labels: ["DRAFT"] }),
    ]);
    const client = fakeGmail({
      threads,
      history: [{ history: [added("d22", "t2", "1002")], historyId: "1002" }],
    });
    await runHistorySync(userId, deps(client).deps);
    expect(await db.thread.findFirstOrThrow({ where: { gmailThreadId: "t2" } })).toMatchObject({
      messageCount: 1,
      userReplied: false,
    });
  });

  it("is idempotent: the same history twice changes nothing and queues no new analysis", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    threads.t1 = thread("t1", "1010", [
      msg("m11", "t1", { date: 1 }),
      msg("m12", "t1", { date: 5 }),
    ]);
    const history = [{ history: [added("m12", "t1", "1010")], historyId: "1010" }];

    await runHistorySync(userId, deps(fakeGmail({ threads, history })).deps);
    // The note gets made from this version (5.3 records it).
    await db.thread.updateMany({
      where: { gmailThreadId: "t1" },
      data: { analyzedHistoryId: 1010n, analysisState: "DONE" },
    });
    // Gmail delivers the same events again (we failed to save the historyId, say).
    await db.googleAccount.update({ where: { userId }, data: { historyId: 1000n } });
    const second = deps(fakeGmail({ threads, history }));
    await expect(runHistorySync(userId, second.deps)).resolves.toMatchObject({
      saved: 1,
      queued: 0,
    });

    expect(second.queued).toEqual([]);
    expect(await db.thread.count()).toBe(2);
    expect(await db.messageMeta.count()).toBe(3);
    expect(await db.thread.findFirstOrThrow({ where: { gmailThreadId: "t1" } })).toMatchObject({
      analysisState: "DONE",
    });
  });

  it("runs the 30-day import again when Gmail no longer has the historyId (D12)", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    const t3 = thread("t3", "4000", [msg("m31", "t3", { date: 8 })]);
    const client = fakeGmail({
      threads: { ...threads, t3 },
      historyError: new GmailApiError("NOT_FOUND", "history.list", 404),
    });
    const { deps: d, queued } = deps(client);

    await expect(runHistorySync(userId, d)).resolves.toEqual({
      status: "resynced",
      saved: 3,
      queued: 3, // t1 and t2 were never analyzed in this test, so they're queued again
    });
    expect(client.listThreads).toHaveBeenCalledWith(
      expect.objectContaining({ q: FIRST_SYNC_QUERY }),
    );
    expect(await db.thread.count()).toBe(3);
    expect(queued).toHaveLength(3);
    expect(await account(userId)).toMatchObject({ historyId: 5000n, syncState: "IDLE" });
  });

  it("keeps the old historyId and throws (for a retry) when a thread can't be fetched", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    const client = fakeGmail({
      threads,
      history: [{ history: [added("m12", "t1", "1010")], historyId: "1010" }],
      getThreadError: new GmailApiError("UNAVAILABLE", "threads.get", 503),
    });
    await expect(runHistorySync(userId, deps(client).deps)).rejects.toBeInstanceOf(GmailApiError);
    expect(await account(userId)).toMatchObject({
      historyId: 1000n,
      syncState: "ERROR",
      lastSyncError: "gmail_unavailable",
      lastSyncErrorAt: new Date("2026-12-10T12:00:00Z"), // PRD 0006, D153
    });
  });

  it.each([
    ["before the first sync is done", { firstSyncCompletedAt: null }, "first_sync_pending"],
    ["when the account needs reconnecting", { status: "NEEDS_RECONNECT" as const }, "not_active"],
  ])("does nothing %s", async (_label, change, reason) => {
    const userId = await syncedUser(initial());
    await db.googleAccount.update({ where: { userId }, data: change });
    const client = fakeGmail({ threads: initial() });
    await expect(runHistorySync(userId, deps(client).deps)).resolves.toEqual({
      status: "skipped",
      reason,
    });
    expect(client.listHistory).not.toHaveBeenCalled();
  });

  it("logs counts only", async () => {
    const threads = initial();
    const userId = await syncedUser(threads);
    await runHistorySync(
      userId,
      deps(
        fakeGmail({
          threads,
          history: [{ history: [added("m11", "t1", "1001")], historyId: "1001" }],
        }),
      ).deps,
    );
    const all = lines.join("\n");
    expect(all).toContain("history sync done");
    expect(all).not.toMatch(/Assunto|ana@empresa|Ana Souza/);
  });
});
