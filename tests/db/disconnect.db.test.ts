import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tokenContext } from "@/server/auth/adapter";
import { deleteEmailData, runDeleteUserData } from "@/server/account/delete-data";
import {
  disconnectGmail,
  GOOGLE_REVOKE_URL,
  SECOND_PASS_DELAY_SECONDS,
  type DisconnectDeps,
} from "@/server/account/disconnect";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { jobs } from "@/server/jobs/definitions";
import { createLogger } from "@/server/log";
import { hashGoogleSub, recordGoogleConsent } from "@/server/funnel/server-events";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const REFRESH = "1//0gFAKErefresh-disconnect-test";
const quiet = createLogger({ level: "error", sink: () => {} });
let userId: string;
let otherId: string;
let seq = 0;

/** A user with a connected Gmail, a session and one of everything made from email. */
async function makeUser(email: string) {
  const user = await db.user.create({
    data: { email, settings: { create: { tiltNotes: false } } },
  });
  const id = user.id;
  await db.googleAccount.create({
    data: {
      userId: id,
      googleSub: `sub-${email}`,
      email,
      scope: "openid email",
      refreshTokenEnc: await box.encrypt(REFRESH, tokenContext.refresh(id)),
      accessTokenEnc: await box.encrypt("ya29.access", tokenContext.access(id)),
      accessTokenExpiresAt: new Date("2026-12-10T13:00:00Z"),
      historyId: 123n,
      syncState: "IDLE",
      firstSyncStartedAt: new Date("2026-12-01T00:00:00Z"),
      firstSyncCompletedAt: new Date("2026-12-01T00:10:00Z"),
      lastSyncedAt: new Date("2026-12-10T11:00:00Z"),
    },
  });
  await db.llmConnection.create({ data: { userId: id, provider: "OLLAMA", status: "CONNECTED" } });
  await db.session.create({
    data: { userId: id, sessionToken: `s-${email}`, expires: new Date("2027-01-01T00:00:00Z") },
  });
  seq += 1;
  const at = new Date("2026-12-09T12:00:00Z");
  const thread = await db.thread.create({
    data: {
      userId: id,
      gmailThreadId: `g${seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  const note = await db.note.create({
    data: {
      userId: id,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      title: "Post-it",
      summary: "…",
      sortAt: at,
    },
  });
  await db.timeSavedEntry.create({
    data: { userId: id, noteId: note.id, day: at, newChars: 2400, cardChars: 150 },
  });
  // An "Aguardando resposta" cycle with one follow-up (PRD 0005; D1 extended).
  await db.followUp.create({
    data: {
      userId: id,
      noteId: note.id,
      threadId: thread.id,
      sentAt: at,
      waitFor: "aprovação da proposta",
      recipientEmail: `r${seq}@exemplo.com`,
      dueAt: at,
      nudges: { create: { at, offChannel: true } },
    },
  });
  const contact = await db.contact.create({
    data: { userId: id, email: `c${seq}@exemplo.com`, lastEmailAt: at },
  });
  await db.threadContact.create({
    data: { threadId: thread.id, contactId: contact.id, lastSeenAt: at },
  });
  const board = await db.customBoard.create({
    data: { userId: id, name: "Mudança", goal: "Acompanhar a mudança", buildState: "READY" },
  });
  await db.customBoardPin.create({
    data: {
      boardId: board.id,
      threadId: thread.id,
      score: 0.9,
      promptVersion: "board-relevance.v1",
    },
  });
  await db.boardSuggestion.create({
    data: {
      userId: id,
      batchId: board.id,
      position: 1,
      name: "Mudança de casa",
      goal: "Acompanhar a mudança de casa",
      about: "Orçamentos da transportadora",
      noteCount: 2,
      promptVersion: "board-suggest.v1",
      notes: { create: [{ threadId: thread.id }] },
    },
  });
  await db.feedbackEvent.create({
    data: { userId: id, threadId: thread.id, kind: "DONE", category: "NEEDS_REPLY" },
  });
  await db.calendarEvent.create({
    data: {
      userId: id,
      threadId: thread.id,
      noteId: note.id,
      title: "Reunião",
      start: at,
      end: at,
      status: "CONFIRMED",
      reason: "…",
    },
  });
  // One tied to the thread, one that isn't (a daily summary): both go (D1).
  for (const [purpose, threadId] of [
    ["CLASSIFY", thread.id],
    ["DAILY_SUMMARY", null],
  ] as const) {
    await db.llmCall.create({
      data: {
        userId: id,
        threadId,
        purpose,
        provider: "OLLAMA",
        model: "llama3.1",
        tokensIn: 100,
        tokensOut: 20,
        latencyMs: 900,
        ok: true,
      },
    });
  }
  await db.dailySummary.create({
    data: {
      userId: id,
      date: new Date("2026-12-10"),
      periodStart: at,
      periodEnd: at,
      text: "Resumo",
      onBoardCount: 1,
      skippedCount: 0,
    },
  });
  return id;
}

async function emailData(id: string) {
  const where = { where: { userId: id } };
  return {
    threads: await db.thread.count(where),
    messages: await db.messageMeta.count(where),
    notes: await db.note.count(where),
    timeEntries: await db.timeSavedEntry.count(where),
    followUps: await db.followUp.count(where),
    nudges: await db.followUpNudge.count({ where: { followUp: { userId: id } } }),
    contacts: await db.contact.count(where),
    threadContacts: await db.threadContact.count({ where: { thread: { userId: id } } }),
    customBoards: await db.customBoard.count(where),
    pins: await db.customBoardPin.count({ where: { board: { userId: id } } }),
    boardSuggestions: await db.boardSuggestion.count(where),
    suggestionNotes: await db.boardSuggestionNote.count({ where: { suggestion: { userId: id } } }),
    feedbackEvents: await db.feedbackEvent.count(where),
    dailySummaries: await db.dailySummary.count(where),
    calendarEvents: await db.calendarEvent.count(where),
    llmCalls: await db.llmCall.count(where),
  };
}

const nothing = {
  threads: 0,
  messages: 0,
  notes: 0,
  timeEntries: 0,
  followUps: 0,
  nudges: 0,
  contacts: 0,
  threadContacts: 0,
  customBoards: 0,
  pins: 0,
  boardSuggestions: 0,
  suggestionNotes: 0,
  feedbackEvents: 0,
  dailySummaries: 0,
  calendarEvents: 0,
  llmCalls: 0,
};

function fakeBoss(queued: Record<string, string[]> = {}) {
  return {
    send: vi.fn(async () => "job-id"),
    schedule: vi.fn(async () => {}),
    unschedule: vi.fn(async () => {}),
    getSchedules: vi.fn(async () => []),
    findJobs: vi.fn(async (name: string) => (queued[name] ?? []).map((id) => ({ id }))),
    cancel: vi.fn(async () => {}),
  };
}

const GRANT_KEY = Buffer.alloc(32, 3);

function deps(fetchImpl?: typeof fetch, boss = fakeBoss()) {
  const fetchMock = vi.fn(fetchImpl ?? (async () => new Response("{}", { status: 200 })));
  const d = {
    db,
    box,
    grantKey: GRANT_KEY,
    boss,
    fetch: fetchMock,
    log: quiet,
  } as unknown as DisconnectDeps;
  return { d, fetchMock, boss };
}

beforeEach(async () => {
  await resetTestDb(db);
  userId = await makeUser("voce@exemplo.com.br");
  otherId = await makeUser("outra@exemplo.com.br");
});
afterAll(() => db.$disconnect());

describe("disconnectGmail (task 10.2)", () => {
  it("dates the status change and the grant's disconnection (PRD 0006, D131)", async () => {
    await recordGoogleConsent(db, GRANT_KEY, userId, "sub-voce@exemplo.com.br");
    await recordGoogleConsent(db, GRANT_KEY, otherId, "sub-outra@exemplo.com.br");
    const before = new Date();
    await disconnectGmail(deps().d, userId);
    const account = await db.googleAccount.findUniqueOrThrow({ where: { userId } });
    expect(account.statusChangedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    const grants = await db.googleGrant.findMany({
      select: { subHash: true, disconnectedAt: true },
    });
    const mine = hashGoogleSub(GRANT_KEY, "sub-voce@exemplo.com.br");
    expect(grants.find((g) => g.subHash === mine)!.disconnectedAt).not.toBeNull();
    expect(grants.find((g) => g.subHash !== mine)!.disconnectedAt).toBeNull();
  });

  it("revokes the token at Google, drops the tokens and resets sync", async () => {
    const { d, fetchMock } = deps();
    await expect(disconnectGmail(d, userId)).resolves.toEqual({
      ok: true,
      revoked: true,
      cancelledJobs: 0,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GOOGLE_REVOKE_URL);
    expect(init.method).toBe("POST");
    expect(String(init.body)).toBe(new URLSearchParams({ token: REFRESH }).toString());

    const account = await db.googleAccount.findUniqueOrThrow({ where: { userId } });
    expect(account).toMatchObject({
      status: "DISCONNECTED",
      refreshTokenEnc: null,
      accessTokenEnc: null,
      accessTokenExpiresAt: null,
      historyId: null,
      firstSyncCompletedAt: null,
      lastSyncedAt: null,
    });
    // The other user is untouched.
    expect((await db.googleAccount.findUniqueOrThrow({ where: { userId: otherId } })).status).toBe(
      "ACTIVE",
    );
  });

  it("stops the schedules, cancels queued jobs, queues both deletion passes and signs out", async () => {
    const boss = fakeBoss({
      [jobs.processThread.name]: ["p1", "p2"],
      [jobs.historySync.name]: ["h1"],
    });
    const { d } = deps(undefined, boss);
    const result = await disconnectGmail(d, userId);
    expect(result).toMatchObject({ ok: true, cancelledJobs: 3 });

    expect(boss.unschedule).toHaveBeenCalled();
    expect(boss.unschedule.mock.calls.every((call) => (call as unknown[])[1] === userId)).toBe(
      true,
    );
    for (const call of boss.findJobs.mock.calls as unknown as [string, { data: object }][]) {
      expect(call[1]).toMatchObject({ data: { userId }, queued: true });
    }
    expect(boss.findJobs).not.toHaveBeenCalledWith(jobs.deleteUserData.name, expect.anything());
    expect(boss.cancel).toHaveBeenCalledWith(jobs.processThread.name, ["p1", "p2"]);
    expect(boss.cancel).toHaveBeenCalledWith(jobs.historySync.name, ["h1"]);

    const sends = boss.send.mock.calls as unknown as [string, object, { startAfter?: number }][];
    expect(sends.map(([name, data]) => [name, data])).toEqual([
      [jobs.deleteUserData.name, { userId, pass: 1 }],
      [jobs.deleteUserData.name, { userId, pass: 2 }],
    ]);
    expect(sends[0][2].startAfter).toBeUndefined();
    expect(sends[1][2].startAfter).toBe(SECOND_PASS_DELAY_SECONDS);

    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect(await db.session.count({ where: { userId: otherId } })).toBe(1);
  });

  it("still disconnects when Google can't be reached, and never logs the token", async () => {
    const lines: string[] = [];
    const log = createLogger({ level: "debug", sink: (line) => lines.push(line) });
    const { d } = deps(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await disconnectGmail({ ...d, log }, userId);
    expect(result).toMatchObject({ ok: true, revoked: false });
    expect((await db.googleAccount.findUniqueOrThrow({ where: { userId } })).status).toBe(
      "DISCONNECTED",
    );
    expect(lines.join("\n")).not.toContain(REFRESH);
    expect(lines.join("\n")).not.toContain("ya29");
  });

  it("can run again on a disconnected account, without calling Google", async () => {
    await disconnectGmail(deps().d, userId);
    const { d, fetchMock, boss } = deps();
    await expect(disconnectGmail(d, userId)).resolves.toMatchObject({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(boss.send).toHaveBeenCalledTimes(2);
  });

  it("answers not_connected for a user without a Google account", async () => {
    const bare = (await db.user.create({ data: { email: "sem@exemplo.com.br" } })).id;
    const { d, boss } = deps();
    await expect(disconnectGmail(d, bare)).resolves.toEqual({ ok: false, reason: "not_connected" });
    expect(boss.send).not.toHaveBeenCalled();
  });
});

describe("delete-user-data (D1)", () => {
  it("deletes every piece of email data and keeps the user, Settings and LLM connection", async () => {
    await disconnectGmail(deps().d, userId);
    await expect(runDeleteUserData({ db, log: quiet }, userId)).resolves.toBe("deleted");

    expect(await emailData(userId)).toEqual(nothing);
    expect(await db.user.count({ where: { id: userId } })).toBe(1);
    expect((await db.settings.findUniqueOrThrow({ where: { userId } })).tiltNotes).toBe(false);
    expect(await db.llmConnection.count({ where: { userId } })).toBe(1);
    expect(await db.googleAccount.count({ where: { userId } })).toBe(1);

    // The other user's data stays.
    const other = await emailData(otherId);
    expect(other.threads).toBe(1);
    expect(other.notes).toBe(1);
    expect(other.timeEntries).toBe(1);
    expect(other.followUps).toBe(1);
    expect(other.nudges).toBe(1);
    expect(other.customBoards).toBe(1);
    expect(other.boardSuggestions).toBe(1);
  });

  it("does nothing once the user has signed in again", async () => {
    await disconnectGmail(deps().d, userId);
    await db.googleAccount.update({ where: { userId }, data: { status: "ACTIVE" } });
    await expect(runDeleteUserData({ db, log: quiet }, userId)).resolves.toBe("skipped");
    expect((await emailData(userId)).threads).toBe(1);
  });

  it("reports what it deleted", async () => {
    await expect(deleteEmailData(db, userId)).resolves.toEqual({
      threads: 1,
      contacts: 1,
      customBoards: 1,
      boardSuggestions: 1,
      dailySummaries: 1,
      feedbackEvents: 1,
      calendarEvents: 1,
      llmCalls: 2,
    });
  });
});
