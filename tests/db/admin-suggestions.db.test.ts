import { beforeEach, afterAll, describe, expect, it } from "vitest";
import { loadSuggestions } from "@/server/admin/suggestions";
import { metricWindow } from "@/server/admin/time";
import { createTestDb, resetTestDb } from "./test-db";

// PRD 0008 req. 33–36, D191, D216: Admin → Indicadores › "Quadros sugeridos pela IA".
// Now is Wednesday 16/12/2026, 12:00 in São Paulo; the period is 30 days.

const db = createTestDb();
const NOW = new Date("2026-12-16T15:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const BATCH = "0193c0de-0000-7000-8000-000000000009";
const load = () => loadSuggestions(db, metricWindow(NOW, 30));

let seq = 0;
let people: string[] = [];

async function person(): Promise<string> {
  seq += 1;
  return (await db.user.create({ data: { email: `pessoa${seq}@exemplo.com.br` } })).id;
}

async function suggestion(
  userId: string,
  data: {
    position?: number;
    shownAt?: Date | null;
    status?: "PENDING" | "ACCEPTED" | "DISMISSED" | "EXPIRED";
    answeredAt?: Date;
    undoneAt?: Date;
    boardId?: string;
  } = {},
) {
  return db.boardSuggestion.create({
    data: {
      userId,
      batchId: BATCH,
      position: data.position ?? 1,
      name: "Tema",
      goal: "Acompanhar o tema de perto",
      about: "Sobre o tema",
      noteCount: 2,
      promptVersion: "board-suggest.v1",
      shownAt: data.shownAt === undefined ? daysAgo(2) : data.shownAt,
      status: data.status ?? "PENDING",
      answeredAt: data.answeredAt ?? (data.status && data.status !== "PENDING" ? daysAgo(2) : null),
      undoneAt: data.undoneAt ?? null,
      boardId: data.boardId ?? null,
    },
  });
}

async function board(userId: string, lastOpenedAt: Date | null = null) {
  return db.customBoard.create({
    data: {
      userId,
      name: `Quadro ${++seq}`,
      goal: "Acompanhar o tema de perto",
      source: "SUGGESTED",
      buildState: "READY",
      lastOpenedAt,
    },
  });
}

/** A pinned post-it on the board, open or resolved. */
async function pin(userId: string, boardId: string, status: "OPEN" | "DONE") {
  seq += 1;
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: "s",
      messageCount: 1,
      firstMessageAt: daysAgo(3),
      lastMessageAt: daysAgo(3),
    },
  });
  await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      status,
      title: "t",
      summary: "s",
      sortAt: daysAgo(3),
    },
  });
  await db.customBoardPin.create({
    data: { boardId, threadId: thread.id, score: 1, promptVersion: "suggestion" },
  });
}

beforeEach(async () => {
  await resetTestDb(db);
  people = [];
  for (let i = 0; i < 10; i += 1) people.push(await person());
});
afterAll(() => db.$disconnect());

describe("loadSuggestions (PRD 0008 req. 33–36)", () => {
  it("hides the tiles under 10 people shown a suggestion, and the staff count nowhere", async () => {
    for (const userId of people.slice(0, 9)) await suggestion(userId, { status: "ACCEPTED" });
    const staff = await person();
    await db.staffMember.create({ data: { userId: staff, role: "ADMIN", createdBy: "test" } });
    await suggestion(staff, { status: "ACCEPTED" });
    // Shown before the period, or never: not in the cohort.
    await suggestion(people[9], { shownAt: daysAgo(40), status: "ACCEPTED" });
    await suggestion(people[9], { shownAt: null, status: "EXPIRED" });
    expect((await load()).tiles).toEqual({ hidden: true });

    await suggestion(people[9], { status: "DISMISSED" });
    expect((await load()).tiles).toMatchObject({
      hidden: false,
      value: { shown: 10, accepted: 9, dismissed: 1, usersShown: 10, usersAccepted: 9 },
    });
  });

  it("counts undo as Agora não and leaves the unanswered out of the rate", async () => {
    for (const userId of people) await suggestion(userId);
    await suggestion(people[0], { status: "ACCEPTED" });
    await suggestion(people[1], { status: "DISMISSED", undoneAt: daysAgo(2) });
    await suggestion(people[2], { status: "DISMISSED" });
    await suggestion(people[3], { status: "EXPIRED" });
    const { tiles } = await load();
    expect(tiles).toMatchObject({
      hidden: false,
      value: {
        shown: 14,
        accepted: 1,
        dismissed: 2,
        unanswered: 11,
        answered: 3,
        acceptanceRate: 1 / 3,
        dismissedShare: 2 / 3,
        usersShown: 10,
        usersAccepted: 1,
      },
    });
  });

  it("'Ainda em uso após 14 dias': opened in the last 7 days or an open post-it (D191)", async () => {
    for (const userId of people) await suggestion(userId);
    const [a, b, c, d, e] = people;
    const old = { status: "ACCEPTED" as const, shownAt: daysAgo(20), answeredAt: daysAgo(20) };
    // Opened 3 days ago: in use.
    await suggestion(a, { ...old, boardId: (await board(a, daysAgo(3))).id });
    // Not opened, but an open pinned post-it: in use.
    const pinned = await board(b);
    await pin(b, pinned.id, "OPEN");
    await suggestion(b, { ...old, boardId: pinned.id });
    // Opened 10 days ago, only a done post-it: not in use.
    const stale = await board(c, daysAgo(10));
    await pin(c, stale.id, "DONE");
    await suggestion(c, { ...old, boardId: stale.id });
    // Deleted board (boardId set to null): not in use.
    await suggestion(d, { ...old });
    // Accepted 5 days ago: too new to count.
    await suggestion(e, { status: "ACCEPTED", boardId: (await board(e, daysAgo(1))).id });

    const { tiles } = await load();
    expect(tiles).toMatchObject({ hidden: false, value: { acceptedOld: 4, inUseShare: 0.5 } });
  });

  it("has no share when no accepted board is 14 days old yet", async () => {
    for (const userId of people) await suggestion(userId, { status: "ACCEPTED" });
    expect((await load()).tiles).toMatchObject({
      hidden: false,
      value: { acceptedOld: 0, inUseShare: null },
    });
  });

  it("draws the positions from answered suggestions, hiding each under 10 people", async () => {
    for (const [i, userId] of people.entries()) {
      await suggestion(userId, { position: 1, status: i < 6 ? "ACCEPTED" : "DISMISSED" });
      await suggestion(userId, { position: 2, status: i < 3 ? "ACCEPTED" : "DISMISSED" });
      // Position 3: 9 people answered, 1 didn't.
      await suggestion(userId, { position: 3, status: i < 9 ? "DISMISSED" : "PENDING" });
    }
    expect((await load()).positions).toEqual([
      { position: 1, bar: { hidden: false, value: { accepted: 6, dismissed: 4, rate: 0.6 } } },
      { position: 2, bar: { hidden: false, value: { accepted: 3, dismissed: 7, rate: 0.3 } } },
      { position: 3, bar: { hidden: true } },
    ]);
  });
});
