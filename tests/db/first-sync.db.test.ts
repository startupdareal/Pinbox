import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleReconnectRequired } from "@/server/auth/google-tokens";
import {
  GmailApiError,
  type GmailClient,
  type GmailThread,
  type ListThreadsOptions,
} from "@/server/gmail/client";
import { FIRST_SYNC_QUERY, runFirstSync, type FirstSyncDeps } from "@/server/gmail/first-sync";
import { saveThread } from "@/server/gmail/save-thread";
import { createLogger } from "@/server/log";
import { gmailBounce, message, outOfOffice, part } from "../fixtures/gmail-messages";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const USER_EMAIL = "voce@exemplo.com.br";
const BODY_SECRET = "CONTEUDO-DO-CORPO-NAO-PODE-SER-SALVO";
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
  opts: { from?: string; labels?: string[]; date: number; attachment?: string },
) {
  return message({
    id,
    threadId,
    labelIds: opts.labels ?? ["INBOX"],
    internalDate: day(opts.date),
    headers: {
      From: opts.from ?? "Ana Souza <ana@empresa.com.br>",
      To: USER_EMAIL,
      Subject: `Assunto ${threadId}`,
    },
    payload: part("multipart/mixed", {
      parts: [
        part("text/plain", { text: `Oi! ${BODY_SECRET}` }),
        ...(opts.attachment
          ? [part("application/pdf", { filename: opts.attachment, attachmentId: "x" })]
          : []),
      ],
    }),
  });
}

const ME = `Você <${USER_EMAIL}>`;

/** Five threads over two pages, covering the cases the import must handle. */
function mailbox(): Record<string, GmailThread> {
  return {
    // Inbound, with a PDF.
    a1: {
      id: "a1",
      historyId: "500",
      messages: [msg("a101", "a1", { date: 1, attachment: "contrato.pdf" })],
    },
    // Inbound, then the user replied (D11).
    a2: {
      id: "a2",
      historyId: "510",
      messages: [
        msg("a201", "a2", { date: 2 }),
        msg("a202", "a2", { date: 3, from: ME, labels: ["SENT"] }),
      ],
    },
    // Only the user's own messages (D10): stored, not analyzed.
    a3: {
      id: "a3",
      historyId: "520",
      messages: [msg("a301", "a3", { date: 4, from: ME, labels: ["SENT"] })],
    },
    // One message in the trash: left out.
    a4: {
      id: "a4",
      historyId: "530",
      messages: [msg("a401", "a4", { date: 5 }), msg("a402", "a4", { date: 6, labels: ["TRASH"] })],
    },
    // Everything in the trash: not saved at all.
    a5: {
      id: "a5",
      historyId: "540",
      messages: [msg("a501", "a5", { date: 7, labels: ["TRASH"] })],
    },
  };
}

function fakeGmail(threads: Record<string, GmailThread>, overrides: Partial<GmailClient> = {}) {
  const ids = Object.keys(threads);
  const pages: Record<string, { ids: string[]; next?: string }> = {
    first: { ids: ids.slice(0, 3), next: "page-2" },
    "page-2": { ids: ids.slice(3) },
  };
  const client = {
    getProfile: vi.fn(async () => ({ emailAddress: USER_EMAIL, historyId: "1000" })),
    listThreads: vi.fn(async (options: ListThreadsOptions = {}) => {
      const page = pages[options.pageToken ?? "first"];
      return {
        threads: page.ids.map((id) => ({ id, historyId: threads[id].historyId })),
        nextPageToken: page.next,
      };
    }),
    getThread: vi.fn(async (id: string) => {
      const thread = threads[id];
      if (!thread) throw new GmailApiError("NOT_FOUND", "threads.get", 404);
      return thread;
    }),
    ...overrides,
  };
  return client;
}

async function signedInUser(overrides: { status?: "ACTIVE" | "NEEDS_RECONNECT" } = {}) {
  const user = await db.user.create({ data: { email: USER_EMAIL } });
  await db.googleAccount.create({
    data: {
      userId: user.id,
      googleSub: "g-1",
      email: USER_EMAIL,
      scope: "openid email https://www.googleapis.com/auth/gmail.readonly",
      ...overrides,
    },
  });
  return user.id;
}

function deps(client: ReturnType<typeof fakeGmail>) {
  const queued: { userId: string; threadId: string; existedWhenQueued: boolean }[] = [];
  const scheduled: string[] = [];
  const d: FirstSyncDeps = {
    db,
    gmail: () => client,
    queueThread: async (payload) => {
      const row = await db.thread.findUnique({ where: { id: payload.threadId } });
      queued.push({ ...payload, existedWhenQueued: row !== null });
    },
    scheduleSync: async (id) => void scheduled.push(id),
    now: () => new Date("2026-12-09T12:00:00Z"),
    log: createLogger({ level: "debug", sink: (line) => void lines.push(line) }),
  };
  return { deps: d, queued, scheduled };
}

const threadByGmailId = (gmailThreadId: string) =>
  db.thread.findFirstOrThrow({ where: { gmailThreadId }, include: { messages: true } });

// ---------------------------------------------------------------------------

describe("first sync", () => {
  it("imports every page with the D10 query and records the sync state", async () => {
    const userId = await signedInUser();
    const client = fakeGmail(mailbox());
    const { deps: d } = deps(client);

    await expect(runFirstSync(userId, d)).resolves.toEqual({
      status: "done",
      saved: 4,
      queued: 3,
      skipped: 1,
      pages: 2,
    });

    expect(client.listThreads).toHaveBeenCalledWith({
      q: "newer_than:30d -in:spam -in:trash -in:chats",
      maxResults: 100,
      pageToken: undefined,
    });
    expect(client.listThreads).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: FIRST_SYNC_QUERY, pageToken: "page-2" }),
    );
    // Headers only: a full fetch costs ~5x the quota, and bodies wait for processing.
    expect(client.getThread).toHaveBeenCalledWith("a1", {
      format: "metadata",
      metadataHeaders: [
        "From",
        "To",
        "Cc",
        "Subject",
        "Date",
        // PRD 0005 req. 21: read into the two flags, never stored.
        "Auto-Submitted",
        "X-Autoreply",
        "X-Autorespond",
        "Precedence",
        "Content-Type",
      ],
    });

    const account = await db.googleAccount.findUniqueOrThrow({ where: { userId } });
    expect(account).toMatchObject({
      syncState: "IDLE",
      historyId: 1000n, // the mailbox's historyId from before the listing
      firstSyncStartedAt: new Date("2026-12-09T12:00:00Z"),
      firstSyncCompletedAt: new Date("2026-12-09T12:00:00Z"),
      lastSyncedAt: new Date("2026-12-09T12:00:00Z"),
      lastSyncError: null,
    });
  });

  it("saves each thread's metadata and messages, never a body", async () => {
    const userId = await signedInUser();
    await runFirstSync(userId, deps(fakeGmail(mailbox())).deps);

    const a1 = await threadByGmailId("a1");
    expect(a1).toMatchObject({
      userId,
      subject: "Assunto a1",
      messageCount: 1,
      historyId: 500n,
      analysisState: "PENDING",
      userReplied: false,
      lastInboundAt: new Date("2026-12-01T12:00:00Z"),
    });
    expect(a1.messages).toEqual([
      expect.objectContaining({
        gmailMessageId: "a101",
        fromName: "Ana Souza",
        fromEmail: "ana@empresa.com.br",
        toAddresses: [{ name: null, email: USER_EMAIL }],
        ccAddresses: [],
        labelIds: ["INBOX"],
        isFromUser: false,
        attachmentNames: [], // filled in by processing's full fetch (5.3)
        sentAt: new Date("2026-12-01T12:00:00Z"),
      }),
    ]);

    const dump = JSON.stringify(
      [
        await db.thread.findMany(),
        await db.messageMeta.findMany(),
        await db.googleAccount.findMany(),
      ],
      (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v),
    );
    expect(dump).not.toContain(BODY_SECRET);
  });

  it("works out 'user replied' (D11), skips analysis for the user's own threads (D10), and drops trashed messages", async () => {
    const userId = await signedInUser();
    await runFirstSync(userId, deps(fakeGmail(mailbox())).deps);

    expect(await threadByGmailId("a2")).toMatchObject({
      messageCount: 2,
      userReplied: true,
      lastInboundAt: new Date("2026-12-02T12:00:00Z"),
      lastMessageAt: new Date("2026-12-03T12:00:00Z"),
      analysisState: "PENDING",
    });
    expect(await threadByGmailId("a3")).toMatchObject({
      lastInboundAt: null,
      userReplied: false,
      analysisState: "NOT_NEEDED",
    });
    const a4 = await threadByGmailId("a4");
    expect(a4.messageCount).toBe(1);
    expect(a4.messages.map((m) => m.gmailMessageId)).toEqual(["a401"]);
    expect(await db.thread.findFirst({ where: { gmailThreadId: "a5" } })).toBeNull();
  });

  it("queues analysis for each thread right after it is saved", async () => {
    const userId = await signedInUser();
    const { deps: d, queued } = deps(fakeGmail(mailbox()));
    await runFirstSync(userId, d);

    const ids = await db.thread.findMany({
      where: { gmailThreadId: { in: ["a1", "a2", "a4"] } },
      select: { id: true },
    });
    expect(queued.map((q) => q.threadId).sort()).toEqual(ids.map((t) => t.id).sort());
    expect(queued.every((q) => q.userId === userId && q.existedWhenQueued)).toBe(true);
  });

  it("is idempotent: running again duplicates nothing and re-queues only what isn't analyzed", async () => {
    const userId = await signedInUser();
    const threads = mailbox();
    await runFirstSync(userId, deps(fakeGmail(threads)).deps);

    // a1 was analyzed from its current version; a2 from an older one.
    await db.thread.updateMany({
      where: { gmailThreadId: "a1" },
      data: { analyzedHistoryId: 500n, analysisState: "DONE" },
    });
    await db.thread.updateMany({
      where: { gmailThreadId: "a2" },
      data: { analyzedHistoryId: 400n, analysisState: "FAILED", analysisAttempts: 2 },
    });
    // A retry after a crash, or a new sign-in before completion.
    await db.googleAccount.update({ where: { userId }, data: { firstSyncCompletedAt: null } });

    const second = deps(fakeGmail(threads));
    await runFirstSync(userId, second.deps);

    expect(await db.thread.count()).toBe(4);
    expect(await db.messageMeta.count()).toBe(5); // a2 has two
    expect(await threadByGmailId("a1")).toMatchObject({ analysisState: "DONE" });
    expect(await threadByGmailId("a2")).toMatchObject({
      analysisState: "PENDING",
      analysisAttempts: 0,
    });
    const queuedGmailIds = await db.thread.findMany({
      where: { id: { in: second.queued.map((q) => q.threadId) } },
      select: { gmailThreadId: true },
    });
    expect(queuedGmailIds.map((t) => t.gmailThreadId).sort()).toEqual(["a2", "a4"]);
  });

  it("skips a thread deleted between listing and fetching", async () => {
    const userId = await signedInUser();
    const threads = mailbox();
    delete (threads as Record<string, GmailThread | undefined>).a2;
    const client = fakeGmail(threads, {
      listThreads: vi.fn(async () => ({ threads: [{ id: "a1" }, { id: "a2" }] })),
    });
    await expect(runFirstSync(userId, deps(client).deps)).resolves.toMatchObject({
      saved: 1,
      skipped: 1,
    });
  });

  it("records the error and throws (for a retry) when Gmail fails, then recovers", async () => {
    const userId = await signedInUser();
    const failing = fakeGmail(mailbox(), {
      getThread: vi.fn(async () => {
        throw new GmailApiError("UNAVAILABLE", "threads.get", 503);
      }),
    });
    await expect(runFirstSync(userId, deps(failing).deps)).rejects.toBeInstanceOf(GmailApiError);
    expect(await db.googleAccount.findUniqueOrThrow({ where: { userId } })).toMatchObject({
      syncState: "ERROR",
      lastSyncError: "gmail_unavailable",
      lastSyncErrorAt: new Date("2026-12-09T12:00:00Z"), // PRD 0006, D153
      firstSyncCompletedAt: null,
      historyId: null,
    });

    await runFirstSync(userId, deps(fakeGmail(mailbox())).deps);
    expect(await db.googleAccount.findUniqueOrThrow({ where: { userId } })).toMatchObject({
      syncState: "IDLE",
      lastSyncError: null,
    });
  });

  it("stops without retrying when Gmail refuses for good (e.g. the API is off), recording why", async () => {
    const userId = await signedInUser();
    const client = fakeGmail(mailbox(), {
      getProfile: vi.fn(async () => {
        throw new GmailApiError(
          "FORBIDDEN",
          "users.getProfile",
          403,
          undefined,
          "accessNotConfigured",
        );
      }),
    });
    await expect(runFirstSync(userId, deps(client).deps)).resolves.toEqual({
      status: "skipped",
      reason: "gmail_refused",
    });
    expect(await db.googleAccount.findUniqueOrThrow({ where: { userId } })).toMatchObject({
      syncState: "ERROR",
      lastSyncError: "gmail_forbidden:accessNotConfigured",
    });
    // The code is readable in the log (a field named `code` would be redacted).
    expect(lines.join("\n")).toContain('"errorCode":"gmail_forbidden:accessNotConfigured"');
  });

  it("stops without retrying when the Google account needs reconnecting", async () => {
    const userId = await signedInUser();
    const client = fakeGmail(mailbox(), {
      getProfile: vi.fn(async () => {
        throw new GoogleReconnectRequired("NEEDS_RECONNECT");
      }),
    });
    await expect(runFirstSync(userId, deps(client).deps)).resolves.toEqual({
      status: "skipped",
      reason: "needs_reconnect",
    });
    expect(await db.googleAccount.findUniqueOrThrow({ where: { userId } })).toMatchObject({
      syncState: "ERROR",
      lastSyncError: "needs_reconnect",
    });
  });

  it.each([
    [
      "no Google account",
      async () => (await db.user.create({ data: { email: "x@y.com" } })).id,
      "no_account",
    ],
    [
      "an account that needs reconnecting",
      () => signedInUser({ status: "NEEDS_RECONNECT" }),
      "not_active",
    ],
    [
      "a finished first sync",
      async () => {
        const id = await signedInUser();
        await db.googleAccount.update({
          where: { userId: id },
          data: { firstSyncCompletedAt: new Date() },
        });
        return id;
      },
      "already_done",
    ],
  ] as const)("does nothing for %s", async (_label, makeUser, reason) => {
    const userId = await makeUser();
    const client = fakeGmail(mailbox());
    await expect(runFirstSync(userId, deps(client).deps)).resolves.toEqual({
      status: "skipped",
      reason,
    });
    expect(client.getProfile).not.toHaveBeenCalled();
  });

  it("saves which messages are out-of-office replies or bounces, never their headers (PRD 0005 D100)", async () => {
    const userId = await signedInUser();
    const sent = msg("s101", "s1", { date: 3, from: ME, labels: ["SENT"] });
    const thread: GmailThread = {
      id: "s1",
      historyId: "600",
      messages: [sent, { ...gmailBounce, threadId: "s1" }, { ...outOfOffice, threadId: "s1" }],
    };
    await saveThread(db, userId, USER_EMAIL, thread, { hasParts: false });
    const rows = await db.messageMeta.findMany({
      orderBy: { gmailMessageId: "asc" },
      select: { gmailMessageId: true, isFromUser: true, isAutoReply: true, isBounce: true },
    });
    expect(rows).toEqual([
      { gmailMessageId: outOfOffice.id, isFromUser: false, isAutoReply: true, isBounce: false },
      { gmailMessageId: gmailBounce.id, isFromUser: false, isAutoReply: false, isBounce: true },
      { gmailMessageId: "s101", isFromUser: true, isAutoReply: false, isBounce: false },
    ]);
  });

  it("queues a sent email that may wait for a reply, like any other (PRD 0005 req. 24)", async () => {
    const userId = await signedInUser();
    const toAna = (id: string, threadId: string, date: number) => {
      const m = msg(id, threadId, { date, from: ME, labels: ["SENT"] });
      const headers = m.payload!.headers!.map((h) =>
        h.name === "To" ? { ...h, value: "Ana Souza <ana@empresa.com.br>" } : h,
      );
      return { ...m, payload: { ...m.payload, headers } };
    };
    const threads = {
      // Inside the 7-day window: analyzed (PRD 0005 req. 6–7).
      s1: { id: "s1", historyId: "600", messages: [toAna("s101", "s1", 5)] },
      // Outside it: stored, no AI call, as D10 did.
      s2: { id: "s2", historyId: "610", messages: [toAna("s201", "s2", 1)] },
    };
    const { deps: d, queued } = deps(fakeGmail(threads));
    await runFirstSync(userId, d);
    expect((await threadByGmailId("s1")).analysisState).toBe("PENDING");
    expect((await threadByGmailId("s2")).analysisState).toBe("NOT_NEEDED");
    const s1 = await threadByGmailId("s1");
    expect(queued.map((q) => q.threadId)).toEqual([s1.id]);
  });

  it("keeps attachment names that processing stored; a full fetch updates them", async () => {
    const userId = await signedInUser();
    const threads = mailbox();
    await runFirstSync(userId, deps(fakeGmail(threads)).deps);
    // Processing (5.3) fetches the thread in full and saves it with its parts.
    const full = await saveThread(db, userId, USER_EMAIL, threads.a1, { hasParts: true });
    expect(full.saved).toBe(true);
    expect(await db.messageMeta.findFirst({ where: { gmailMessageId: "a101" } })).toMatchObject({
      attachmentNames: ["contrato.pdf"],
    });

    // A later headers-only sync doesn't wipe them.
    await db.googleAccount.update({ where: { userId }, data: { firstSyncCompletedAt: null } });
    await runFirstSync(userId, deps(fakeGmail(threads)).deps);
    expect(await db.messageMeta.findFirst({ where: { gmailMessageId: "a101" } })).toMatchObject({
      attachmentNames: ["contrato.pdf"],
    });
  });

  it("logs counts only: no subjects, addresses or body text", async () => {
    const userId = await signedInUser();
    await runFirstSync(userId, deps(fakeGmail(mailbox())).deps);
    const all = lines.join("\n");
    expect(all).toContain("first sync done");
    expect(all).not.toMatch(/Assunto|ana@empresa|Ana Souza|contrato\.pdf/);
    expect(all).not.toContain(BODY_SECRET);
  });
});
