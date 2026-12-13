// Usuários' queries (PRD 0006 req. 25–30; D151–D156) on a real database.

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { USERS_PAGE_SIZE } from "@/lib/admin-users";
import { requestResync } from "@/server/admin/resync";
import { searchUsers, userDetails } from "@/server/admin/users";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const now = new Date("2026-12-16T15:00:00Z"); // 12:00 in São Paulo
const at = (iso: string) => new Date(iso);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const query = { q: "", filter: "todos" as const, page: 1 };

type Made = Awaited<ReturnType<typeof makeUser>>;

async function makeUser(
  email: string,
  options: {
    name?: string;
    createdAt: string;
    google?: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED" | "SYNCING";
    ai?: "CONNECTED" | "ERROR" | "NOT_CONFIGURED" | null;
    activeDays?: string[];
    staff?: boolean;
  },
) {
  const user = await db.user.create({
    data: {
      email,
      name: options.name,
      createdAt: at(options.createdAt),
      settings: { create: { timeZone: "America/Recife" } },
    },
  });
  if (options.google) {
    await db.googleAccount.create({
      data: {
        userId: user.id,
        googleSub: `sub-${email}`,
        email,
        scope: "openid email",
        status: options.google === "SYNCING" ? "ACTIVE" : options.google,
        syncState: options.google === "SYNCING" ? "FIRST_SYNC" : "IDLE",
        firstSyncCompletedAt: options.google === "SYNCING" ? null : at("2026-12-01T00:00:00Z"),
      },
    });
  }
  if (options.ai) {
    await db.llmConnection.create({
      data: { userId: user.id, provider: "ANTHROPIC", status: options.ai, model: "claude-x" },
    });
  }
  for (const d of options.activeDays ?? []) {
    await db.userActivityDay.create({ data: { userId: user.id, day: day(d) } });
  }
  if (options.staff) {
    await db.staffMember.create({ data: { userId: user.id, role: "SUPPORT", createdBy: "test" } });
  }
  return user;
}

let ana: Made;
let bruno: Made;
let carla: Made;
let staff: Made;

beforeEach(async () => {
  await resetTestDb(db);
  ana = await makeUser("ana@exemplo.com", {
    name: "Ana Souza",
    createdAt: "2026-12-01T12:00:00Z",
    google: "ACTIVE",
    ai: "CONNECTED",
    activeDays: ["2026-12-15", "2026-12-16"],
  });
  bruno = await makeUser("bruno@Exemplo.com", {
    name: "Bruno Lima",
    createdAt: "2026-12-05T12:00:00Z",
    google: "NEEDS_RECONNECT",
    ai: "ERROR",
    activeDays: ["2026-12-10"],
  });
  carla = await makeUser("carla@empresa.example", {
    createdAt: "2026-12-10T12:00:00Z",
    google: "SYNCING",
    ai: null,
    // The last 4 days are 13–16/12: last seen on the 12th is inactive.
    activeDays: ["2026-12-12"],
  });
  staff = await makeUser("equipe@pinbox.example", {
    name: "Equipe",
    createdAt: "2026-11-20T12:00:00Z",
    google: "ACTIVE",
    ai: "CONNECTED",
    activeDays: ["2026-12-16"],
    staff: true,
  });
});

afterAll(() => db.$disconnect());

describe("searchUsers (req. 25–27)", () => {
  it("lists everyone, staff included, newest first, with chips and counts", async () => {
    const page = await searchUsers(db, query, now);
    expect(page.rows.map((r) => r.email)).toEqual([
      "carla@empresa.example",
      "bruno@Exemplo.com",
      "ana@exemplo.com",
      "equipe@pinbox.example",
    ]);
    expect(page.rows.map((r) => [r.gmail, r.ai.state])).toEqual([
      ["SYNCING", "NONE"],
      ["NEEDS_RECONNECT", "ERROR"],
      ["CONNECTED", "WORKING"],
      ["CONNECTED", "WORKING"],
    ]);
    expect(page.counts).toEqual({ todos: 4, gmail: 1, ia: 2, inativos: 2 });
    expect(page).toMatchObject({ matches: 4, page: 1, pages: 1 });
  });

  it("filters", async () => {
    const emails = async (filter: "gmail" | "ia" | "inativos") =>
      (await searchUsers(db, { ...query, filter }, now)).rows.map((r) => r.email).sort();
    expect(await emails("gmail")).toEqual(["bruno@Exemplo.com"]);
    expect(await emails("ia")).toEqual(["bruno@Exemplo.com", "carla@empresa.example"]);
    expect(await emails("inativos")).toEqual(["bruno@Exemplo.com", "carla@empresa.example"]);
  });

  it("finds a name or email part and an ID prefix, case ignored", async () => {
    const find = async (q: string) =>
      (await searchUsers(db, { ...query, q }, now)).rows.map((r) => r.email);
    expect(await find("SOUZA")).toEqual(["ana@exemplo.com"]);
    expect(await find("exemplo.COM")).toEqual(["bruno@Exemplo.com", "ana@exemplo.com"]);
    expect(await find(bruno.id.slice(0, 8).toUpperCase())).toContain("bruno@Exemplo.com");
    expect(await find(carla.id)).toEqual(["carla@empresa.example"]);
    expect(await find("ninguém")).toEqual([]);
    // The search narrows the matches, never the filter counts (D151).
    const page = await searchUsers(db, { ...query, q: "souza" }, now);
    expect(page).toMatchObject({ matches: 1, counts: { todos: 4 } });
  });

  it("counts post-its from the last 30 days only", async () => {
    // One note per thread.
    for (const [i, createdAt] of ["2026-12-15T12:00:00Z", "2026-11-01T12:00:00Z"].entries()) {
      const thread = await db.thread.create({
        data: {
          userId: ana.id,
          gmailThreadId: `t${i}`,
          subject: "Assunto",
          messageCount: 1,
          firstMessageAt: now,
          lastMessageAt: now,
        },
      });
      await db.note.create({
        data: {
          userId: ana.id,
          threadId: thread.id,
          llmCategory: "GOOD_TO_KNOW",
          category: "GOOD_TO_KNOW",
          title: "Título",
          summary: "Resumo",
          sortAt: now,
          createdAt: at(createdAt),
        },
      });
    }
    const page = await searchUsers(db, { ...query, q: "ana@" }, now);
    expect(page.rows[0].notes).toBe(1);
  });

  it("pages by 25 and keeps the page in range", async () => {
    for (let i = 0; i < USERS_PAGE_SIZE; i += 1) {
      await db.user.create({
        data: { email: `extra${i}@exemplo.com`, createdAt: at("2026-12-12T00:00:00Z") },
      });
    }
    const first = await searchUsers(db, query, now);
    expect(first.rows).toHaveLength(USERS_PAGE_SIZE);
    expect(first.pages).toBe(2);
    const last = await searchUsers(db, { ...query, page: 9 }, now);
    expect(last.page).toBe(2);
    expect(last.rows).toHaveLength(4);
  });
});

describe("userDetails (req. 28, D153)", () => {
  it("shows codes, never messages, and the 30-day usage", async () => {
    await db.googleAccount.update({
      where: { userId: bruno.id },
      data: {
        lastSyncError: "gmail_forbidden:domainPolicy",
        lastSyncErrorAt: at("2026-12-05T21:21:00Z"),
        lastSyncedAt: at("2026-12-05T21:20:00Z"),
      },
    });
    await db.llmConnection.update({
      where: { userId: bruno.id },
      data: { lastError: "UNREACHABLE", lastCheckedAt: at("2026-12-11T01:05:00Z") },
    });
    const details = await userDetails(db, bruno.id, now);
    expect(details).toMatchObject({
      email: "bruno@Exemplo.com",
      timeZone: "America/Recife",
      isStaff: false,
      gmail: {
        state: "NEEDS_RECONNECT",
        error: { code: "gmail_forbidden", at: at("2026-12-05T21:21:00Z") },
      },
      ai: {
        provider: "ANTHROPIC",
        state: "ERROR",
        model: "claude-x",
        error: { code: "llm_unreachable" },
      },
      usage: { notes: 0, rejected: 0, awaiting: 0, savedMinutes: 0, activeDays: 1 },
    });

    await db.googleAccount.update({
      where: { userId: bruno.id },
      data: { lastSyncError: "something the code never writes" },
    });
    expect((await userDetails(db, bruno.id, now))?.gmail.error?.code).toBe("unknown_error");
    expect((await userDetails(db, staff.id, now))?.isStaff).toBe(true);
    expect(await userDetails(db, "01900000-0000-7000-8000-000000000000", now)).toBeNull();
  });
});

describe("requestResync (req. 30, D156)", () => {
  it("queues the history sync, the import when it never finished, nothing when not connected", async () => {
    const enqueue = vi.fn(async () => "job");
    expect(await requestResync({ db, enqueue }, ana.id)).toEqual({ ok: true, job: "historySync" });
    expect(await requestResync({ db, enqueue }, carla.id)).toEqual({ ok: true, job: "firstSync" });
    expect(await requestResync({ db, enqueue }, bruno.id)).toEqual({
      ok: false,
      reason: "not_connected",
    });
    expect(enqueue.mock.calls).toEqual([
      ["historySync", ana.id],
      ["firstSync", carla.id],
    ]);
  });
});
