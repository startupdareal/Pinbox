import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { FeedbackKind, NoteCategory } from "@/generated/prisma/client";
import { markDone, rejectNote } from "@/server/notes/feedback";
import { localDay } from "@/lib/local-day";
import { awaitingTotals } from "@/lib/stats";
import { groupLedger, summarizeLedger, type LedgerEntry } from "@/lib/time-saved";
import { dayToDate } from "@/server/notes/time-entries";
import { awaitingTotalsSql, ledgerGroups, loadStats } from "@/server/queries/stats";
import { createTestDb, resetTestDb } from "./test-db";

// Stats for nerds (PRD 0002 §4.5; task 6.2), and from v4 the time-saved ledger (PRD 0004 §4,
// task 4.0): every note() below gets one entry dated by its creation day, as the backfill
// writes for notes analysed before v4.

const db = createTestDb();
const TZ = "America/Sao_Paulo"; // UTC−3
const TODAY = "2026-12-11";
const NOW = new Date("2026-12-11T18:00:00Z"); // 15:00 in São Paulo
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function thread(owner = userId) {
  const at = new Date("2026-12-01T12:00:00Z");
  return db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: `Assunto ${seq}`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
}

async function note(
  llmCategory: NoteCategory,
  createdAt: string,
  threadChars: number,
  cardChars = 0,
  opts: { owner?: string; category?: NoteCategory } = {},
) {
  const owner = opts.owner ?? userId;
  const t = await thread(owner);
  const created = await db.note.create({
    data: {
      userId: owner,
      threadId: t.id,
      llmCategory,
      category: opts.category ?? llmCategory,
      title: "Título",
      summary: "Resumo",
      sortAt: new Date(createdAt),
      createdAt: new Date(createdAt),
      threadChars,
      cardChars,
      status: "OPEN",
    },
  });
  await db.timeSavedEntry.create({
    data: {
      userId: owner,
      noteId: created.id,
      day: dayToDate(localDay(new Date(createdAt), TZ)),
      newChars: Math.max(0, threadChars),
      cardChars,
      noTimeData: threadChars <= 0,
    },
  });
  return created;
}

async function feedback(kind: FeedbackKind, createdAt: string) {
  await db.feedbackEvent.create({
    data: {
      userId,
      kind,
      category: "NEEDS_REPLY",
      reasons: kind === "REJECTED" ? ["BAD_SUMMARY"] : [],
      createdAt: new Date(createdAt),
    },
  });
}

async function call(
  purpose: "CLASSIFY" | "DAILY_SUMMARY",
  createdAt: string,
  tokens: [number, number],
  latencyMs: number,
  threadId: string | null,
) {
  await db.llmCall.create({
    data: {
      userId,
      threadId,
      purpose,
      provider: "ANTHROPIC",
      model: "claude-sonnet-5-5",
      tokensIn: tokens[0],
      tokensOut: tokens[1],
      latencyMs,
      ok: true,
      createdAt: new Date(createdAt),
    },
  });
}

describe("loadStats: Visão geral", () => {
  it("adds up time by the entry's local day and the note's current category (D75)", async () => {
    // 1166 × 2 + 100 chars, card 100: 2 minutes of avoided reading, on Dec 10 local time.
    await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166 * 2 + 100, 100);
    // A D13 switch moved it to Skipped: it counts as triage now, not as a Prazo.
    await note("DEADLINE", "2026-12-11T12:00:00Z", 1166 + 50, 50, { category: "SKIPPED" });
    // Ignored emails count 6 s each, measured or not (req. 5).
    await note("SKIPPED", "2026-12-09T12:00:00Z", 1166 * 4, 300);
    await note("SKIPPED", "2026-12-09T13:00:00Z", 0);
    // 02:00 UTC on Dec 5 is Dec 4 in São Paulo: outside the 7 days.
    await note("NEEDS_REPLY", "2026-12-05T02:00:00Z", 99999);
    // Someone else's.
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 99999, 0, { owner: other });

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.range).toEqual({ from: "2026-12-05", to: TODAY, bucket: "day", days: 7 });
    const { ledger } = overview;
    expect([ledger.emails, ledger.ignored]).toEqual([4, 3]);
    expect(ledger.avoided).toBeCloseTo(2);
    expect(ledger.triage).toBeCloseTo(0.3);
    expect(ledger.total).toBeCloseTo(2.3);
    expect(ledger.bySource.SKIPPED).toBeCloseTo(0.3);
    expect(ledger.bySource.NEEDS_REPLY).toBeCloseTo(2);
    expect(ledger.bySource.DEADLINE).toBe(0);
    expect(ledger.buckets).toHaveLength(7);
    const day = (d: string) => ledger.buckets.find((b) => b.start === d)?.minutes;
    expect(day("2026-12-10")).toBeCloseTo(2);
    expect(day("2026-12-09")).toBeCloseTo(0.2);
    expect(day("2026-12-11")).toBeCloseTo(0.1);
  });

  it("resolving changes nothing; rejecting takes the post-it's time out (req. 11)", async () => {
    // Three 1-minute post-its on Dec 10.
    await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166);
    const done = await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166);
    const rejected = await note("NEEDS_ACTION", "2026-12-10T15:00:00Z", 1166);
    const before = (await loadStats(db, userId, "7", TZ, NOW)).overview;
    expect(before.ledger.avoided).toBeCloseTo(3);

    expect((await markDone(db, userId, done.id, NOW)).ok).toBe(true);
    const resolved = (await loadStats(db, userId, "7", TZ, NOW)).overview;
    expect(resolved.ledger).toEqual(before.ledger);
    expect(resolved.coverage.resolved).toBe(1);

    expect((await rejectNote(db, userId, rejected.id, ["BAD_SUMMARY"], NOW)).ok).toBe(true);
    const after = (await loadStats(db, userId, "7", TZ, NOW)).overview;
    expect(after.ledger.avoided).toBeCloseTo(2);
    // The time stays on its entry's day, never on the click's.
    expect(after.ledger.buckets.find((b) => b.start === "2026-12-10")?.minutes).toBeCloseTo(2);
    expect(after.ledger.buckets.find((b) => b.start === TODAY)?.minutes).toBe(0);
    // Still created in the period (D81); its rejection event is stamped by the real clock.
    expect(after.trust.created).toBe(3);
  });

  it("counts the 30 days and, from the first day with data, weeks", async () => {
    await db.googleAccount.create({
      data: {
        userId,
        googleSub: "sub",
        email: "voce@exemplo.com.br",
        scope: "x",
        firstSyncStartedAt: new Date("2026-11-03T12:00:00Z"),
      },
    });
    await note("GOOD_TO_KNOW", "2026-11-04T12:00:00Z", 1166 + 10, 10);
    await note("GOOD_TO_KNOW", "2026-12-10T12:00:00Z", 1166 + 10, 10);

    const thirty = await loadStats(db, userId, "30", TZ, NOW);
    expect(thirty.overview.ledger.emails).toBe(1);

    const all = await loadStats(db, userId, "tudo", TZ, NOW);
    expect(all.overview.range.from).toBe("2026-11-03");
    expect(all.overview.range.bucket).toBe("week");
    expect(all.overview.ledger.buckets[0]).toEqual({ start: "2026-11-02", minutes: 1 });
    expect(all.overview.ledger.buckets.at(-1)).toEqual({ start: "2026-12-07", minutes: 1 });
    expect(all.overview.ledger.emails).toBe(2);
  });

  it("sums tokens and the mean classify time per conversation (D44)", async () => {
    const a = await thread();
    const b = await thread();
    await call("CLASSIFY", "2026-12-10T12:00:00Z", [1000, 50], 2000, a.id);
    await call("CLASSIFY", "2026-12-10T12:01:00Z", [1000, 50], 1000, a.id); // the retry
    await call("CLASSIFY", "2026-12-11T12:00:00Z", [500, 20], 1800, b.id);
    await call("DAILY_SUMMARY", "2026-12-11T11:00:00Z", [300, 80], 9000, null);
    await call("CLASSIFY", "2026-11-01T12:00:00Z", [7777, 7777], 7777, b.id); // too old

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.tokensIn).toBe(2800);
    expect(overview.tokensOut).toBe(200);
    expect(overview.meanLatencyMs).toBe(2400); // (2000 + 1000 + 1800) ÷ 2 threads
  });

  it("has no mean time without calls, and no model without a connection", async () => {
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.meanLatencyMs).toBeNull();
    expect(overview.model).toBeNull();
    expect(overview.ledger.total).toBe(0);
  });

  it("shows the connected model's name", async () => {
    await db.llmConnection.create({
      data: { userId, provider: "ANTHROPIC", model: "claude-sonnet-5-5", status: "CONNECTED" },
    });
    expect((await loadStats(db, userId, "7", TZ, NOW)).overview.model).toBe("claude-sonnet-5-5");
  });

  it("counts rejections (old ones too) and 'Deveria estar no quadro' by the click's day (D43)", async () => {
    await feedback("REJECTED", "2026-12-10T12:00:00Z");
    await feedback("NOT_IMPORTANT", "2026-12-09T12:00:00Z");
    await feedback("SHOULD_BE_ON_BOARD", "2026-12-11T12:00:00Z");
    await feedback("DONE", "2026-12-11T12:00:00Z");
    await feedback("REJECTED", "2026-11-01T12:00:00Z"); // outside
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.rejected).toBe(2);
    expect(overview.shouldBeOnBoard).toBe(1);
  });
});

describe("loadStats: Rejeitados (task 7.1)", () => {
  it("lists the period's rejections newest first, with titles, reasons and old ones", async () => {
    const replied = await note("NEEDS_REPLY", "2026-12-08T12:00:00Z", 2000, 100);
    await db.note.update({ where: { id: replied.id }, data: { title: "Reunião com a Priya" } });
    await note("NEEDS_REPLY", "2026-12-08T13:00:00Z", 2000, 100);
    await note("DEADLINE", "2026-12-09T12:00:00Z", 2000, 100);
    await db.feedbackEvent.createMany({
      data: [
        {
          userId,
          threadId: replied.threadId,
          kind: "REJECTED",
          category: "NEEDS_REPLY",
          reasons: ["WRONG_CATEGORY", "BAD_SUMMARY"],
          createdAt: new Date("2026-12-11T17:30:00Z"),
        },
        // Its thread was deleted: no title, no link.
        {
          userId,
          threadId: null,
          kind: "REJECTED",
          category: "DEADLINE",
          reasons: ["OUT_OF_PERIOD"],
          createdAt: new Date("2026-12-10T12:00:00Z"),
        },
        {
          userId,
          kind: "NOT_IMPORTANT",
          category: "NEEDS_REPLY",
          createdAt: new Date("2026-12-09T12:00:00Z"),
        },
        {
          userId,
          kind: "DONE",
          category: "NEEDS_REPLY",
          createdAt: new Date("2026-12-10T12:00:00Z"),
        },
        {
          userId,
          kind: "REJECTED",
          category: "NEEDS_REPLY",
          reasons: ["BAD_SUMMARY"],
          createdAt: new Date("2026-11-01T12:00:00Z"), // before the period
        },
      ],
    });

    const { rejections, now } = await loadStats(db, userId, "7", TZ, NOW);
    expect(now).toBe(NOW.toISOString());
    expect(rejections.total).toBe(3);
    expect(rejections.legacy).toBe(1);
    expect(rejections.postIts).toBe(3);
    expect(rejections.reasonCounts).toEqual({
      WRONG_CATEGORY: 1,
      BAD_SUMMARY: 1,
      OUT_OF_PERIOD: 1,
    });
    expect(rejections.byCategory.NEEDS_REPLY).toEqual({ rejected: 2, postIts: 2 });
    expect(rejections.byCategory.DEADLINE).toEqual({ rejected: 1, postIts: 1 });
    expect(
      rejections.recent.map((r) => [r.title, r.reasons, r.legacy, r.threadId !== null]),
    ).toEqual([
      ["Reunião com a Priya", ["WRONG_CATEGORY", "BAD_SUMMARY"], false, true],
      [null, ["OUT_OF_PERIOD"], false, false],
      [null, [], true, false],
    ]);
    expect(rejections.recent[0].at).toBe("2026-12-11T17:30:00.000Z");
  });
});

// ─── PRD 0004: the ledger, coverage and trust ───────────────────────────────

/** One more entry for a note: a later analysis that read new messages. */
async function entry(
  noteId: string,
  day: string,
  newChars: number,
  cardChars: number,
  noTimeData = false,
  owner = userId,
) {
  await db.timeSavedEntry.create({
    data: { userId: owner, noteId, day: dayToDate(day), newChars, cardChars, noTimeData },
  });
}

/** Rounds every number, so sums added in a different order compare equal. */
const rounded = (value: unknown): unknown =>
  typeof value === "number"
    ? Math.round(value * 1e9) / 1e9
    : Array.isArray(value)
      ? value.map(rounded)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]))
        : value;

describe("loadStats: the time-saved ledger (PRD 0004 req. 2–9)", () => {
  it("gives the same numbers in SQL as time-saved.ts over the same entries (Tech. §7)", async () => {
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    const a = await note("NEEDS_REPLY", "2026-12-05T12:00:00Z", 9000, 300);
    await entry(a.id, "2026-12-07", 1400, 340); // a reply, with the card it got then
    await entry(a.id, "2026-12-09", 90, 360); // shorter than its card: floored at 0
    const b = await note("DEADLINE", "2026-12-06T02:00:00Z", 5000, 200); // Dec 5 in São Paulo
    await db.note.update({ where: { id: b.id }, data: { status: "DONE" } });
    const c = await note("NEEDS_ACTION", "2026-12-08T12:00:00Z", 4000, 150);
    await db.note.update({ where: { id: c.id }, data: { status: "REJECTED" } });
    await note("GOOD_TO_KNOW", "2026-12-10T12:00:00Z", 0, 120); // no time data
    const rescued = await note("SKIPPED", "2026-12-10T12:00:00Z", 2500, 0, {
      category: "GOOD_TO_KNOW",
    });
    await entry(rescued.id, "2026-12-11", 600, 80, true); // a failed analysis
    for (let i = 0; i < 7; i++)
      await note("SKIPPED", `2026-12-${String((i % 6) + 5).padStart(2, "0")}T12:00:00Z`, 800);
    await note("NEEDS_REPLY", "2026-11-20T12:00:00Z", 7000, 100); // before the period
    await note("NEEDS_REPLY", "2026-12-08T12:00:00Z", 7000, 100, { owner: other });

    // The same entries, read back with their notes' current placement.
    const rows = await db.timeSavedEntry.findMany({
      where: { userId },
      select: {
        day: true,
        newChars: true,
        cardChars: true,
        noTimeData: true,
        note: { select: { category: true, status: true } },
      },
    });
    const entries: LedgerEntry[] = rows.map((r) => ({
      day: r.day.toISOString().slice(0, 10),
      category: r.note.category,
      rejected: r.note.status === "REJECTED",
      newChars: r.newChars,
      cardChars: r.cardChars,
      noTimeData: r.noTimeData,
    }));

    for (const period of ["7", "30", "tudo"] as const) {
      const { overview } = await loadStats(db, userId, period, TZ, NOW);
      const inTs = summarizeLedger(groupLedger(entries), overview.range);
      expect(rounded(overview.ledger)).toEqual(rounded(inTs));
    }
    const byKey = (g: { day: string; category: string; rejected: boolean }) =>
      `${g.day}|${g.category}|${g.rejected}`;
    const range = { from: "2026-12-05", to: TODAY };
    const sql = (await ledgerGroups(db, userId, range)).sort((x, y) =>
      byKey(x).localeCompare(byKey(y)),
    );
    const ts = groupLedger(entries.filter((e) => e.day >= range.from && e.day <= range.to)).sort(
      (x, y) => byKey(x).localeCompare(byKey(y)),
    );
    expect(sql).toEqual(ts);
    expect(sql.length).toBeGreaterThan(5);
  });

  it("follows the note's current category and status: rescued, switched off, rejected, undone", async () => {
    // Rescued with "Deveria estar no quadro": the AI said SKIPPED.
    await note("SKIPPED", "2026-12-10T12:00:00Z", 1166 * 4, 0, { category: "NEEDS_ACTION" });
    // Its type switched off in Settings (D13): SKIPPED now, so triage.
    await note("GOOD_TO_KNOW", "2026-12-10T12:00:00Z", 1166 * 9, 0, {
      category: "SKIPPED",
    });
    const rejected = await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 1166 * 2, 0);
    await db.note.update({ where: { id: rejected.id }, data: { status: "REJECTED" } });

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.ledger.avoided).toBeCloseTo(4);
    expect(overview.ledger.triage).toBeCloseTo(0.1);
    expect(overview.ledger.bySource.NEEDS_ACTION).toBeCloseTo(4);
    expect(overview.ledger.emails).toBe(3);
    // The rejected one still counts as created, for "Post-its certeiros" (D81).
    expect(overview.trust.created).toBe(2);
    expect(overview.coverage.postIts).toBe(1);

    await db.note.update({ where: { id: rejected.id }, data: { status: "OPEN" } });
    const undone = await loadStats(db, userId, "7", TZ, NOW);
    expect(undone.overview.ledger.avoided).toBeCloseTo(6);
  });

  it("counts a note's later entries on their own days, and flags without time data", async () => {
    const a = await note("NEEDS_REPLY", "2026-12-01T12:00:00Z", 1166 * 30, 0); // before the week
    await entry(a.id, "2026-12-10", 1166 * 3, 1166);
    await entry(a.id, "2026-12-11", 0, 0, true);

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.ledger.avoided).toBeCloseTo(2);
    expect(overview.ledger.noTimeData).toBe(1);
    expect(overview.ledger.buckets.find((b) => b.start === "2026-12-10")?.minutes).toBeCloseTo(2);
    expect(overview.coverage.postIts).toBe(1); // one note, two entries in the period
  });
});

describe("loadStats: coverage and trust (PRD 0004 req. 17–21)", () => {
  async function event(noteId: string, createdAt: string, hidden = false) {
    const n = await db.note.findUniqueOrThrow({ where: { id: noteId } });
    await db.calendarEvent.create({
      data: {
        userId,
        threadId: n.threadId,
        noteId,
        title: `Evento ${++seq}`,
        start: new Date("2026-12-20T15:00:00Z"),
        end: new Date("2026-12-20T16:00:00Z"),
        status: "CONFIRMED",
        reason: "Reunião marcada",
        hidden,
        createdAt: new Date(createdAt),
      },
    });
  }

  it("counts resolved post-its per category and the dates that reached the calendar", async () => {
    const done = await note("DEADLINE", "2026-12-09T12:00:00Z", 2000, 100);
    await db.note.update({ where: { id: done.id }, data: { status: "DONE" } });
    const expired = await note("DEADLINE", "2026-12-09T12:00:00Z", 2000, 100);
    await db.note.update({ where: { id: expired.id }, data: { status: "EXPIRED" } });
    const reply = await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 2000, 100);
    await event(reply.id, "2026-12-10T12:00:00Z");
    await event(reply.id, "2026-12-11T12:00:00Z", true); // "Não é um compromisso"
    await event(done.id, "2026-11-20T12:00:00Z"); // before the period

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.coverage.byCategory.DEADLINE).toEqual({ postIts: 2, resolved: 1 });
    expect(overview.coverage.byCategory.NEEDS_REPLY).toEqual({ postIts: 1, resolved: 0 });
    expect([overview.coverage.postIts, overview.coverage.resolved]).toEqual([3, 1]);
    expect(overview.coverage.dates).toBe(1);
  });

  it("hides a category switched off in Settings from Coverage (req. 17)", async () => {
    await db.settings.create({ data: { userId, showGoodToKnow: false } });
    await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 2000, 100);
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.coverage.shown).toEqual(["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE"]);
  });

  it("gives the hit rate over the post-its created, and 'de N ignorados' with the rescued", async () => {
    for (let i = 0; i < 4; i++) await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 2000, 100);
    for (let i = 0; i < 3; i++) await note("SKIPPED", "2026-12-10T12:00:00Z", 800);
    await feedback("REJECTED", "2026-12-10T15:00:00Z");
    await feedback("SHOULD_BE_ON_BOARD", "2026-12-10T15:00:00Z");

    const { overview, rejections } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.trust).toMatchObject({
      created: 4,
      rejected: 1,
      rescued: 1,
      ignoredSeen: 4,
      fewData: true,
    });
    expect(overview.trust.hitRate).toBeCloseTo(0.75);
    // Rejeitados divides by the same `created` (req. 28).
    expect(rejections.postIts).toBe(4);
  });
});

describe("loadStats: the first day with data (PRD 0004 req. 10, D79–D80)", () => {
  it("starts 'Desde o início' at the earliest entry when it's before the first sync", async () => {
    await db.googleAccount.create({
      data: {
        userId,
        googleSub: "sub",
        email: "voce@exemplo.com.br",
        scope: "x",
        firstSyncStartedAt: new Date("2026-12-09T12:00:00Z"),
      },
    });
    // Notes read on the first sync carry their older messages' days.
    await note("NEEDS_REPLY", "2026-12-02T12:00:00Z", 2000, 100);

    const all = await loadStats(db, userId, "tudo", TZ, NOW);
    expect(all.overview.range.from).toBe("2026-12-02");
    const week = await loadStats(db, userId, "7", TZ, NOW);
    expect(week.overview.range.days).toBe(7);
  });

  it("divides the daily mean by the days since the first data inside the period", async () => {
    await db.googleAccount.create({
      data: {
        userId,
        googleSub: "sub",
        email: "voce@exemplo.com.br",
        scope: "x",
        firstSyncStartedAt: new Date("2026-12-10T12:00:00Z"),
      },
    });
    await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 2000, 100);
    const week = await loadStats(db, userId, "7", TZ, NOW);
    expect(week.overview.range).toMatchObject({ from: "2026-12-05", days: 2 });
  });
});

describe("loadStats: Aguardando resposta (PRD 0005 req. 35–39, D96, D108)", () => {
  type Outcome = "OPEN" | "ANSWERED" | "CLOSED_BY_USER" | "NO_ANSWER" | "BOUNCED" | "REJECTED";

  /** One cycle on its own Aguardando note, with its follow-ups' rows (no text anywhere). */
  async function cycle(
    sentAt: string,
    outcome: Outcome,
    opts: { answeredAt?: string; nudges?: [string, boolean][]; owner?: string } = {},
  ) {
    const owner = opts.owner ?? userId;
    const t = await thread(owner);
    const n = await db.note.create({
      data: {
        userId: owner,
        threadId: t.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: "Proposta",
        summary: "Resumo",
        sortAt: new Date(sentAt),
        status: outcome === "REJECTED" ? "REJECTED" : "OPEN",
      },
    });
    const nudges = (opts.nudges ?? []).map(([at, offChannel]) => ({
      at: new Date(at),
      offChannel,
    }));
    const last = nudges.reduce<Date | null>((a, b) => (a && a > b.at ? a : b.at), null);
    return db.followUp.create({
      data: {
        userId: owner,
        noteId: n.id,
        threadId: t.id,
        sentAt: new Date(sentAt),
        waitFor: "a proposta",
        recipientEmail: "tomas@northwind.example",
        dueAt: new Date(sentAt),
        outcome,
        answeredAt: opts.answeredAt ? new Date(opts.answeredAt) : null,
        lastNudgeAt: last,
        nudgesInThread: nudges.filter((x) => !x.offChannel).length,
        nudgesOffChannel: nudges.filter((x) => x.offChannel).length,
        nudges: { create: nudges },
      },
    });
  }

  async function seed() {
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    await cycle("2026-12-05T12:00:00Z", "ANSWERED", {
      answeredAt: "2026-12-09T12:00:00Z",
      nudges: [
        ["2026-12-06T12:00:00Z", false],
        ["2026-12-08T12:00:00Z", true], // the one that worked
      ],
    });
    await cycle("2026-12-06T12:00:00Z", "ANSWERED", { answeredAt: "2026-12-07T00:00:00Z" });
    await cycle("2026-12-07T12:00:00Z", "CLOSED_BY_USER", {
      nudges: [["2026-12-09T12:00:00Z", false]],
    });
    await cycle("2026-12-08T12:00:00Z", "OPEN", { nudges: [["2026-12-10T12:00:00Z", true]] });
    await cycle("2026-12-09T12:00:00Z", "REJECTED");
    await cycle("2026-12-10T12:00:00Z", "BOUNCED");
    // Dec 4 at 23:30 in São Paulo: before the 7 days, though Dec 5 in UTC.
    await cycle("2026-12-05T02:30:00Z", "ANSWERED", {
      answeredAt: "2026-12-05T12:00:00Z",
      nudges: [["2026-12-05T02:45:00Z", false]], // Dec 4 too
    });
    // An old cycle answered within the period: its follow-up of Dec 5 counts and worked.
    await cycle("2026-11-20T12:00:00Z", "ANSWERED", {
      answeredAt: "2026-12-06T12:00:00Z",
      nudges: [["2026-12-05T12:00:00Z", false]],
    });
    await cycle("2026-12-08T12:00:00Z", "ANSWERED", {
      owner: other,
      answeredAt: "2026-12-09T12:00:00Z",
    });
  }

  it("gives the same numbers in SQL as lib/stats.ts over the same rows (Tech. §7)", async () => {
    await seed();
    const rows = await db.followUp.findMany({
      where: { userId },
      include: { nudges: true },
    });
    const cycles = rows.map((r) => ({
      id: r.id,
      sentDay: localDay(r.sentAt, TZ),
      sentAt: r.sentAt,
      outcome: r.outcome,
      lastNudgeAt: r.lastNudgeAt,
      answeredAt: r.answeredAt,
    }));
    const nudges = rows.flatMap((r) =>
      r.nudges.map((n) => ({ followUpId: r.id, at: n.at, day: localDay(n.at, TZ) })),
    );
    for (const range of [
      { from: "2026-12-05", to: TODAY },
      { from: "2026-11-12", to: TODAY },
      { from: "2026-12-04", to: "2026-12-04" },
    ]) {
      const sql = await awaitingTotalsSql(db, userId, TZ, range);
      const ts = awaitingTotals(cycles, nudges, range);
      expect({ ...sql, answerMs: Math.round(sql.answerMs) }).toEqual({
        ...ts,
        answerMs: Math.round(ts.answerMs),
      });
    }
    expect(await awaitingTotalsSql(db, userId, TZ, { from: "2026-12-05", to: TODAY })).toEqual({
      started: 6,
      answered: 2,
      closedByUser: 1,
      nudgesMade: 5,
      nudgesWorked: 2,
      // The sum: 1 day after the last follow-up, and 12 hours after the email.
      answerMs: 1.5 * 86_400_000,
      answerCount: 2,
    });
  });

  it("shows the fifth tile, the row and the cycles in 'created' and Rejeitados", async () => {
    await seed();
    await note("NEEDS_REPLY", "2026-12-10T12:00:00Z", 2000, 100);
    await db.feedbackEvent.create({
      data: {
        userId,
        kind: "REJECTED",
        category: "AWAITING_REPLY",
        reasons: ["WRONG_CATEGORY"],
        createdAt: new Date("2026-12-09T15:00:00Z"),
      },
    });

    const { overview, rejections } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.coverage.awaiting).toEqual({ started: 6, answered: 2 });
    expect([overview.coverage.postIts, overview.coverage.resolved]).toEqual([1 + 6, 0 + 2 + 1]);
    expect(overview.closed).toEqual({
      started: 6,
      answered: 2,
      nudgesMade: 5,
      nudgesWorked: 2,
      fewNudges: false,
      meanAnswerDays: 0.8, // (1 day + 12 hours) ÷ 2, one decimal
    });
    expect(overview.trust).toMatchObject({ created: 1 + 6, rejected: 1 });
    expect(rejections.byCategory.AWAITING_REPLY).toEqual({ rejected: 1, postIts: 6 });
    expect(rejections.matrix.AWAITING_REPLY.WRONG_CATEGORY).toBe(1);
    // An Aguardando note never counts as a post-it of its own (D108).
    expect(rejections.byCategory.NEEDS_REPLY.postIts).toBe(1);
  });

  it("counts a note that became Aguardando under Precisa responder in Time, never in the tiles (D107)", async () => {
    const reply = await note("NEEDS_REPLY", "2026-12-09T12:00:00Z", 6000, 200);
    const before = (await loadStats(db, userId, "7", TZ, NOW)).overview;
    await db.note.update({ where: { id: reply.id }, data: { category: "AWAITING_REPLY" } });
    const after = (await loadStats(db, userId, "7", TZ, NOW)).overview;
    expect(after.ledger.total).toBeCloseTo(before.ledger.total);
    expect(after.ledger.bySource.NEEDS_REPLY).toBeCloseTo(before.ledger.bySource.NEEDS_REPLY);
    expect(after.ledger.bySource.NEEDS_REPLY).toBeGreaterThan(0);
    expect(after.coverage.byCategory.NEEDS_REPLY.postIts).toBe(0);
    expect(after.trust.created).toBe(0);
  });

  it("hides the tile and the row when the switch is off; 'created' still counts the cycles", async () => {
    await db.settings.create({ data: { userId, showAwaitingReply: false } });
    await cycle("2026-12-08T12:00:00Z", "OPEN");
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.coverage.awaiting).toBeNull();
    expect(overview.closed).toBeNull();
    expect(overview.trust.created).toBe(1);
  });

  it("has '—' and the low-data count with few or no answers", async () => {
    await cycle("2026-12-08T12:00:00Z", "OPEN", { nudges: [["2026-12-10T12:00:00Z", false]] });
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.closed).toMatchObject({
      started: 1,
      answered: 0,
      nudgesMade: 1,
      nudgesWorked: 0,
      fewNudges: true,
      meanAnswerDays: null,
    });
  });
});
