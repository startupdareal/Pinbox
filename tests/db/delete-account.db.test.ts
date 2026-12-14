// "Excluir conta" (PRD 0006 req. 31, D130): nothing of the user is left but the Google
// grant's hash (marked deleted) and the admin log row.

import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/server/account/delete-account";
import { GOOGLE_REVOKE_URL } from "@/server/account/disconnect";
import { logAccess } from "@/server/admin/access-log";
import { tokenContext } from "@/server/auth/adapter";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { hashGoogleSub } from "@/server/funnel/server-events";
import { createLogger } from "@/server/log";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const grantKey = randomBytes(32);
const quiet = createLogger({ level: "error", sink: () => {} });
const REFRESH = "1//0gFAKErefresh-delete-account-test";
const at = new Date("2026-12-09T12:00:00Z");

/** A user with one of everything: email data, connections, activity, funnel, usage. */
async function makeUser(email: string) {
  const user = await db.user.create({ data: { email, name: "Pessoa", settings: { create: {} } } });
  const userId = user.id;
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: `sub-${email}`,
      email,
      scope: "openid email",
      refreshTokenEnc: await box.encrypt(REFRESH, tokenContext.refresh(userId)),
    },
  });
  await db.googleGrant.create({ data: { subHash: hashGoogleSub(grantKey, `sub-${email}`) } });
  await db.llmConnection.create({ data: { userId, provider: "OLLAMA", status: "CONNECTED" } });
  await db.session.create({
    data: { userId, sessionToken: `s-${email}`, expires: new Date("2027-01-01T00:00:00Z") },
  });
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g-${email}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  await db.messageMeta.create({
    data: {
      userId,
      threadId: thread.id,
      gmailMessageId: `m-${email}`,
      fromEmail: "alguem@exemplo.com",
      sentAt: at,
      isFromUser: false,
      labelIds: [],
      attachmentNames: [],
    },
  });
  const note = await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      title: "Post-it",
      summary: "…",
      sortAt: at,
    },
  });
  await db.timeSavedEntry.create({
    data: { userId, noteId: note.id, day: at, newChars: 2400, cardChars: 150 },
  });
  await db.followUp.create({
    data: {
      userId,
      noteId: note.id,
      threadId: thread.id,
      sentAt: at,
      waitFor: "a proposta",
      recipientEmail: "r@exemplo.com",
      dueAt: at,
      nudges: { create: { at, offChannel: true } },
    },
  });
  const contact = await db.contact.create({
    data: { userId, email: "c@exemplo.com", lastEmailAt: at },
  });
  await db.threadContact.create({
    data: { threadId: thread.id, contactId: contact.id, lastSeenAt: at },
  });
  const board = await db.customBoard.create({
    data: { userId, name: "Mudança", goal: "Acompanhar", buildState: "READY" },
  });
  await db.customBoardPin.create({
    data: { boardId: board.id, threadId: thread.id, score: 0.9, promptVersion: "v1" },
  });
  await db.boardSuggestion.create({
    data: {
      userId,
      batchId: board.id,
      position: 1,
      name: "Mudança",
      goal: "Acompanhar a mudança",
      about: "Orçamentos da mudança",
      noteCount: 2,
      promptVersion: "board-suggest.v1",
      notes: { create: [{ threadId: thread.id }] },
    },
  });
  await db.feedbackEvent.create({
    data: { userId, threadId: thread.id, kind: "DONE", category: "NEEDS_REPLY" },
  });
  await db.calendarEvent.create({
    data: {
      userId,
      threadId: thread.id,
      noteId: note.id,
      title: "Reunião",
      start: at,
      end: at,
      status: "CONFIRMED",
      reason: "…",
    },
  });
  await db.llmCall.create({
    data: {
      userId,
      threadId: thread.id,
      purpose: "CLASSIFY",
      provider: "OLLAMA",
      model: "m",
      tokensIn: 1,
      tokensOut: 1,
      latencyMs: 1,
      ok: true,
    },
  });
  await db.dailySummary.create({
    data: {
      userId,
      date: new Date("2026-12-10"),
      periodStart: at,
      periodEnd: at,
      text: "Resumo",
      onBoardCount: 1,
      skippedCount: 0,
    },
  });
  await db.userActivityDay.create({ data: { userId, day: new Date("2026-12-09T00:00:00Z") } });
  await db.funnelEvent.create({ data: { name: "CONSENT_GRANTED", userId, sessionId: "sess-1" } });
  await db.gmailApiMinute.create({ data: { userId, minute: at, calls: 3, errors: 0, units: 15 } });
  return userId;
}

/** Every UUID column in the schema holding `id`, except the admin log's. */
async function rowsWith(id: string) {
  const columns = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'uuid'`;
  const found: string[] = [];
  for (const { table_name, column_name } of columns) {
    if (table_name === "admin_access_logs") continue;
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM "${table_name}" WHERE "${column_name}" = $1::uuid`,
      id,
    );
    if (n > 0) found.push(`${table_name}.${column_name}`);
  }
  return found;
}

function fakeBoss() {
  return {
    send: vi.fn(async () => "job-id"),
    schedule: vi.fn(async () => {}),
    unschedule: vi.fn(async () => {}),
    getSchedules: vi.fn(async () => []),
    findJobs: vi.fn(async () => []),
    cancel: vi.fn(async () => {}),
  };
}

const okFetch = () => vi.fn(async () => new Response(null, { status: 200 }));

let userId: string;
let otherId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = await makeUser("sai@exemplo.com");
  otherId = await makeUser("fica@exemplo.com");
});

afterAll(() => db.$disconnect());

describe("deleteAccount", () => {
  it("leaves only the grant's hash and the log row", async () => {
    expect(await rowsWith(userId)).not.toEqual([]);
    const staffId = (await db.user.create({ data: { email: "equipe@exemplo.com" } })).id;
    await logAccess(db, { staffUserId: staffId, action: "DELETE_USER", targetUserId: userId });
    const fetch = okFetch();
    const boss = fakeBoss();

    const result = await deleteAccount(
      { db, box, grantKey, boss: boss as never, fetch, log: quiet },
      userId,
    );

    expect(result).toEqual({ ok: true, revoked: true, cancelledJobs: 0 });
    expect(await rowsWith(userId)).toEqual([]);
    // The token was revoked at Google before it was dropped.
    expect(fetch).toHaveBeenCalledWith(
      GOOGLE_REVOKE_URL,
      expect.objectContaining({ method: "POST" }),
    );
    const body = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body;
    expect(String(body)).toBe(new URLSearchParams({ token: REFRESH }).toString());
    // Kept: the grant's hash (marked deleted, the cap counts it) and the log row.
    const grant = await db.googleGrant.findUnique({
      where: { subHash: hashGoogleSub(grantKey, "sub-sai@exemplo.com") },
    });
    expect(grant?.deletedAt).toBeInstanceOf(Date);
    expect(await db.adminAccessLog.count({ where: { targetUserId: userId } })).toBe(1);
    // The funnel keeps its count, with no user.
    expect(await db.funnelEvent.count({ where: { sessionId: "sess-1", userId: null } })).toBe(1);
    // Nobody else is touched.
    expect(await db.thread.count({ where: { userId: otherId } })).toBe(1);
    expect(await db.session.count({ where: { userId: otherId } })).toBe(1);
  });

  it("refuses staff accounts and unknown IDs", async () => {
    await db.staffMember.create({ data: { userId, role: "SUPPORT", createdBy: "test" } });
    const deps = { db, box, grantKey, boss: fakeBoss() as never, fetch: okFetch(), log: quiet };
    expect(await deleteAccount(deps, userId)).toEqual({ ok: false, reason: "staff" });
    expect(await db.user.count({ where: { id: userId } })).toBe(1);
    expect(await deleteAccount(deps, "01900000-0000-7000-8000-000000000000")).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  });
});
