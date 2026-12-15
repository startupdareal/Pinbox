// Req. 29: a user's Gmail-derived text never reaches staff. Seeds one user with a marker in
// every email-derived field, then runs every admin loader and action and renders both
// pages, and looks for the markers in all of it. tests/guards/admin-privacy.test.ts checks
// the code itself.

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTestDb } from "./test-db";

const { db, current } = await vi.hoisted(async () => {
  const { createTestDb: make } = await import("./test-db");
  return { db: make(), current: { user: null as null | { id: string; email: string } } };
});

vi.mock("@/server/db", () => ({ getDb: () => db }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => current.user }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/admin/usuarios",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/server/jobs/queue", () => ({ enqueue: vi.fn(async () => "job"), getBoss: vi.fn() }));

const { loadMetrics } = await import("@/server/admin/metrics");
const { loadKpis } = await import("@/server/admin/kpis");
const { requireStaff, staffAccess } = await import("@/server/admin/staff");
const { searchUsers, userDetails } = await import("@/server/admin/users");
const { openUser, resyncUser, deleteUser, setUserFeature } =
  await import("@/app/admin/usuarios/actions");
const { KpisScreen } = await import("@/components/admin/KpisScreen");
const { UsersScreen } = await import("@/components/admin/users/UsersScreen");
const { ToastProvider } = await import("@/components/ui/Toast");

const now = new Date("2026-12-16T15:00:00Z");
const at = new Date("2026-12-15T12:00:00Z");
const MARK = "ZQX";
/** Every seeded string from the mailbox carries MARK; none may come out. */
const leaks = (value: unknown) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return [...text.matchAll(/[\w.@-]*ZQX[\w.@-]*/gi)].map((m) => m[0]);
};

let userId: string;

beforeAll(async () => {
  await resetTestDb(db);
  const user = await db.user.create({
    data: { email: "pessoa@exemplo.com", name: "Pessoa Teste", settings: { create: {} } },
  });
  userId = user.id;
  await db.googleAccount.create({
    data: { userId, googleSub: "sub-1", email: user.email, scope: "s", lastSyncedAt: at },
  });
  await db.llmConnection.create({
    data: { userId, provider: "OPENAI", status: "ERROR", lastError: "AUTH", model: "gpt-x" },
  });
  await db.userActivityDay.create({ data: { userId, day: new Date("2026-12-15T00:00:00Z") } });
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `${MARK}-thread`,
      subject: `${MARK} assunto da conversa`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  await db.messageMeta.create({
    data: {
      userId,
      threadId: thread.id,
      gmailMessageId: `${MARK}-msg`,
      sentAt: at,
      fromName: `${MARK} Remetente`,
      fromEmail: `remetente-${MARK}@exemplo.com`,
      toAddresses: [`destino-${MARK}@exemplo.com`],
      isFromUser: false,
      labelIds: [`${MARK}_LABEL`],
      attachmentNames: [`${MARK}.pdf`],
    },
  });
  const note = await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      title: `${MARK} título do post-it`,
      summary: `${MARK} resumo`,
      task: `${MARK} tarefa`,
      sortAt: at,
      createdAt: at,
    },
  });
  await db.feedbackEvent.create({
    data: {
      userId,
      threadId: thread.id,
      kind: "REJECTED",
      category: "NEEDS_REPLY",
      reasons: ["OUT_OF_PERIOD"],
    },
  });
  await db.followUp.create({
    data: {
      userId,
      noteId: note.id,
      threadId: thread.id,
      sentAt: at,
      waitFor: `${MARK} a proposta`,
      recipientName: `${MARK} Destinatário`,
      recipientEmail: `para-${MARK}@exemplo.com`,
      dueAt: at,
    },
  });
  const contact = await db.contact.create({
    data: {
      userId,
      email: `contato-${MARK}@exemplo.com`,
      name: `${MARK} Contato`,
      lastEmailAt: at,
    },
  });
  await db.threadContact.create({
    data: { threadId: thread.id, contactId: contact.id, lastSeenAt: at },
  });
  await db.calendarEvent.create({
    data: {
      userId,
      threadId: thread.id,
      noteId: note.id,
      title: `${MARK} reunião`,
      location: `${MARK} sala`,
      start: at,
      end: at,
      status: "CONFIRMED",
      reason: `${MARK} motivo`,
    },
  });
  await db.dailySummary.create({
    data: {
      userId,
      date: new Date("2026-12-15"),
      periodStart: at,
      periodEnd: at,
      text: `${MARK} resumo do dia`,
      onBoardCount: 1,
      skippedCount: 0,
    },
  });
  const board = await db.customBoard.create({
    data: {
      userId,
      name: `${MARK} quadro`,
      goal: `${MARK} objetivo`,
      buildState: "READY",
      source: "SUGGESTED",
      lastOpenedAt: at,
    },
  });
  // PRD 0008 D209: a suggestion's name, goal and reason come from the mailbox too.
  await db.boardSuggestion.create({
    data: {
      userId,
      batchId: "0193c0de-0000-7000-8000-00000000000a",
      position: 1,
      name: `${MARK} sugestão`,
      goal: `${MARK} objetivo sugerido`,
      about: `${MARK} motivo`,
      noteCount: 2,
      promptVersion: "board-suggest.v1",
      status: "ACCEPTED",
      shownAt: at,
      answeredAt: at,
      boardId: board.id,
      notes: { create: [{ threadId: thread.id }] },
    },
  });

  const staff = await db.user.create({ data: { email: "equipe@pinbox.example", name: "Equipe" } });
  await db.staffMember.create({ data: { userId: staff.id, role: "ADMIN", createdBy: "test" } });
  current.user = { id: staff.id, email: staff.email };
});

afterAll(() => db.$disconnect());

describe("nothing from Gmail reaches staff (req. 29)", () => {
  it("the seed holds the markers", async () => {
    expect(leaks(await db.note.findMany({ select: { title: true } }))).not.toEqual([]);
    expect(
      leaks(await db.boardSuggestion.findMany({ select: { name: true, goal: true, about: true } })),
    ).toHaveLength(3);
  });

  it("Indicadores: the metrics, the logged loader and the rendered page", async () => {
    const metrics = await loadMetrics(db, now, 30);
    expect(leaks(metrics)).toEqual([]);
    const staff = await requireStaff();
    const viaLoader = await loadKpis(staff, 30, {
      access: staffAccess,
      metrics: async (period) => loadMetrics(db, now, period),
    });
    const html = renderToString(
      createElement(KpisScreen, {
        metrics: { ...viaLoader, computedAt: viaLoader.computedAt },
        cap: 100,
        oauthTesting: true,
      }),
    );
    expect(html).toContain("Indicadores");
    expect(leaks(html)).toEqual([]);
  });

  it("Usuários: the list, a search, the rendered page and every action", async () => {
    const staff = await requireStaff();
    for (const q of ["", "pessoa", userId.slice(0, 8)]) {
      const page = await staffAccess(staff, "SEARCH_USERS", null, () =>
        searchUsers(db, { q, filter: "todos", page: 1 }, now),
      );
      expect(page.rows.map((r) => r.email)).toContain("pessoa@exemplo.com");
      expect(leaks(page)).toEqual([]);
      const html = renderToString(
        createElement(
          ToastProvider,
          null,
          createElement(UsersScreen, {
            data: page,
            query: { q, filter: "todos", page: 1 },
            now,
            staffName: staff.name,
            canDelete: true,
            canEditFeatures: true,
            actions: { openUser, resyncUser, deleteUser, setUserFeature },
          }),
        ),
      );
      expect(html).toContain("pessoa@exemplo.com");
      expect(leaks(html)).toEqual([]);
    }

    expect(leaks(await userDetails(db, userId, now))).toEqual([]);
    const opened = await openUser(userId);
    expect(opened?.details.ai.error?.code).toBe("llm_auth");
    expect(leaks(opened)).toEqual([]);
    expect(leaks(await resyncUser(userId))).toEqual([]);
    expect(await deleteUser(userId, "outra@exemplo.com")).toBe("wrong_email");
    // PRD 0010: a feature switch, and the drawer and list that show it.
    expect(await setUserFeature(userId, "FOLLOW_UP_NUDGE", false)).toBe("saved");
    expect((await openUser(userId))?.details.features).toEqual({
      followUpNudge: false,
      boardSuggestions: true,
    });
    const listed = await searchUsers(db, { q: "", filter: "todos", page: 1 }, now);
    expect(listed.rows.find((r) => r.id === userId)?.off).toEqual(["FOLLOW_UP_NUDGE"]);
    expect(leaks(listed)).toEqual([]);

    // Each of those left its row; the IP truncated; only SET_FEATURE has a detail.
    const rows = await db.adminAccessLog.findMany({
      select: { action: true, ip: true, detail: true },
    });
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set(["VIEW_KPIS", "SEARCH_USERS", "VIEW_USER", "RESYNC_USER", "SET_FEATURE"]),
    );
    expect(rows.filter((r) => r.detail !== null)).toEqual([
      { action: "SET_FEATURE", ip: "203.0.113.0", detail: "FOLLOW_UP_NUDGE=off" },
    ]);
    expect(new Set(rows.map((r) => r.ip))).toEqual(new Set(["203.0.113.0"]));
  });
});
