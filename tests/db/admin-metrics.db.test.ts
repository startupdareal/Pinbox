import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LlmProvider, NoteCategory } from "@/generated/prisma/enums";
import { loadMetrics, type AdminMetrics } from "@/server/admin/metrics";
import { createTestDb, resetTestDb } from "./test-db";

// Tasks 3.1–3.8 of tasks-0006: every Indicadores block on one seeded fixture.
//
// Now is Wednesday 16/12/2026, 12:00 in São Paulo; this week started Monday 14/12.
// - Cohort A: 12 people who signed up the week of 26/10 (Anthropic).
// - Cohort B: 9 people, week of 09/11 (OpenAI): under the minimum group.
// - Cohort C: 10 people, week of 07/12 (2 OpenAI, 4 Gemini, 3 Ollama, 1 without AI).
// - One staff member who does everything, and must count nowhere (D162).
// So the providers have 12, 11, 4 and 3 users.

const db = createTestDb();
const NOW = new Date("2026-12-16T15:00:00Z");
const at = (iso: string) => new Date(iso);
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

let seq = 0;
const A: string[] = [];
const B: string[] = [];
const C: string[] = [];
let staff = "";

async function person(
  cohort: string[] | null,
  signup: string,
  provider: LlmProvider | null,
  status: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED" = "ACTIVE",
) {
  const n = ++seq;
  const user = await db.user.create({ data: { email: `pessoa${n}@exemplo.com.br` } });
  await db.googleAccount.create({
    data: {
      userId: user.id,
      googleSub: `sub-${n}`,
      email: `pessoa${n}@exemplo.com.br`,
      scope: "",
      status,
      statusChangedAt: at(signup),
    },
  });
  await db.googleGrant.create({ data: { subHash: `hash-${n}`, firstGrantedAt: at(signup) } });
  await db.funnelEvent.create({
    data: { name: "CONSENT_GRANTED", userId: user.id, at: at(signup) },
  });
  if (provider) {
    await db.llmConnection.create({
      data: { userId: user.id, provider, status: "CONNECTED" },
    });
  }
  cohort?.push(user.id);
  return user.id;
}

const activity = (users: string[], day: string) =>
  db.userActivityDay.createMany({
    data: users.map((userId) => ({ userId, day: at(`${day}T00:00:00Z`) })),
    skipDuplicates: true,
  });

async function thread(userId: string, analysisState: "DONE" | "FAILED" = "DONE") {
  return db.thread.create({
    data: {
      userId,
      gmailThreadId: `t${++seq}`,
      subject: `Assunto secreto ${seq}`,
      messageCount: 1,
      firstMessageAt: at("2026-12-10T12:00:00Z"),
      lastMessageAt: at("2026-12-10T12:00:00Z"),
      analysisState,
    },
  });
}

/** A note with one time entry; returns its thread id. */
async function note(
  userId: string,
  category: NoteCategory,
  day: string,
  provider: LlmProvider,
  opts: { failed?: boolean; classifyAt?: string } = {},
) {
  const t = await thread(userId, opts.failed ? "FAILED" : "DONE");
  const created = await db.note.create({
    data: {
      userId,
      threadId: t.id,
      llmCategory: category,
      category,
      title: "Título secreto",
      summary: "Resumo secreto",
      sortAt: at(`${day}T12:00:00Z`),
      threadChars: 11_660,
      cardChars: 0,
      status: "OPEN",
      llmProvider: provider,
    },
  });
  // 11,660 characters avoided = 10 minutes (PRD 0004's 1,166 a minute).
  await db.timeSavedEntry.create({
    data: {
      userId,
      noteId: created.id,
      day: at(`${day}T00:00:00Z`),
      newChars: 11_660,
      cardChars: 0,
    },
  });
  await db.llmCall.create({
    data: {
      userId,
      threadId: t.id,
      purpose: "CLASSIFY",
      provider,
      model: "m",
      tokensIn: 1,
      tokensOut: 1,
      latencyMs: 1,
      ok: true,
      createdAt: at(opts.classifyAt ?? `${day}T12:00:00Z`),
    },
  });
  return { threadId: t.id, noteId: created.id };
}

const done = (userId: string, iso: string) =>
  db.feedbackEvent.create({
    data: { userId, kind: "DONE", category: "NEEDS_REPLY", createdAt: at(iso) },
  });

async function followUp(userId: string, sentAt: string, answeredAt: string | null) {
  const { threadId, noteId } = await note(userId, "AWAITING_REPLY", sentAt.slice(0, 10), "OPENAI");
  await db.followUp.create({
    data: {
      userId,
      noteId,
      threadId,
      sentAt: at(sentAt),
      waitFor: "a proposta",
      recipientEmail: "contato@cliente.example",
      dueAt: at(sentAt),
      outcome: answeredAt ? "ANSWERED" : "OPEN",
      answeredAt: answeredAt ? at(answeredAt) : null,
    },
  });
}

let m30: AdminMetrics;
let m7: AdminMetrics;

beforeAll(async () => {
  await resetTestDb(db);
  for (let i = 0; i < 12; i++) await person(A, "2026-10-27T12:00:00Z", "ANTHROPIC");
  for (let i = 0; i < 9; i++) await person(B, "2026-11-10T12:00:00Z", "OPENAI");
  const cProviders: (LlmProvider | null)[] = [
    "OPENAI",
    "OPENAI",
    "GEMINI",
    "GEMINI",
    "GEMINI",
    "GEMINI",
    "OLLAMA",
    "OLLAMA",
    "OLLAMA",
    null,
  ];
  for (const p of cProviders) await person(C, "2026-12-08T12:00:00Z", p);
  staff = await person(null, "2026-10-27T12:00:00Z", "ANTHROPIC");
  await db.staffMember.create({ data: { userId: staff, role: "ADMIN", createdBy: "cli" } });

  // Accounts: one stale reconnect (10 days), one recent (3 days), one disconnected.
  await db.googleAccount.update({
    where: { userId: A[0] },
    data: { status: "NEEDS_RECONNECT", statusChangedAt: at("2026-12-06T12:00:00Z") },
  });
  await db.googleAccount.update({
    where: { userId: A[1] },
    data: { status: "NEEDS_RECONNECT", statusChangedAt: at("2026-12-13T12:00:00Z") },
  });
  await db.googleAccount.update({ where: { userId: A[2] }, data: { status: "DISCONNECTED" } });
  await db.googleGrant.update({
    where: { subHash: "hash-3" },
    data: { disconnectedAt: at("2026-12-15T12:00:00Z") },
  });
  await db.googleGrant.create({
    data: {
      subHash: "hash-left",
      firstGrantedAt: at("2026-09-01T12:00:00Z"),
      deletedAt: at("2026-12-14T12:00:00Z"),
    },
  });

  // Activity. A: all of week 1, half of week 2, a quarter of week 4.
  await activity(A, "2026-11-03");
  await activity(A.slice(0, 6), "2026-11-10");
  await activity(A.slice(0, 3), "2026-11-24");
  // B: all of week 4 (07/12), but B is hidden, so it can't move week-4 retention.
  await activity(B, "2026-12-08");
  // C: half last week (its signup week), all of them this week.
  await activity(C.slice(0, 5), "2026-12-09");
  await activity(C, "2026-12-15");
  for (const day of ["2026-11-03", "2026-11-10", "2026-11-24", "2026-12-08", "2026-12-15"]) {
    await activity([staff], day);
  }

  // Loops. Last week: 3 of B and 3 of C (those 3 within 48 h of their first board).
  for (const u of B.slice(0, 3)) await done(u, "2026-12-09T15:00:00Z");
  for (const u of C.slice(0, 3)) await done(u, "2026-12-09T15:00:00Z");
  // This week: 4 of C resolve a post-it, a 5th gets an answer.
  for (const u of C.slice(0, 4)) await done(u, "2026-12-15T15:00:00Z");
  await followUp(C[4], "2026-12-10T12:00:00Z", "2026-12-15T00:00:00Z");
  await followUp(C[5], "2026-12-11T12:00:00Z", null);
  await done(staff, "2026-12-15T15:00:00Z");
  await done(staff, "2026-12-09T15:00:00Z");

  // Funnel. 20 tabs saw the landing page in the period (and 3 before it).
  const tab = (i: number) => `5b0f9e8a-3c2d-4e1f-9a8b-${String(i).padStart(12, "0")}`;
  for (let i = 0; i < 23; i++) {
    await db.funnelEvent.create({
      data: {
        name: "LANDING_VIEW",
        sessionId: tab(i),
        at: i < 20 ? at("2026-12-01T12:00:00Z") : at("2026-10-01T12:00:00Z"),
      },
    });
  }
  for (let i = 0; i < 8; i++) {
    await db.funnelEvent.create({
      data: { name: "GOOGLE_CLICK", sessionId: tab(i), at: at("2026-12-01T12:01:00Z") },
    });
  }
  for (const i of [8, 9, 9]) {
    await db.funnelEvent.create({
      data: { name: "CONSENT_DENIED", sessionId: tab(i), at: at("2026-12-01T12:02:00Z") },
    });
  }
  // C: 9 connected an AI, 8 saw their first board 10 minutes after signing up (one after 30).
  for (const u of C.slice(0, 9)) {
    await db.funnelEvent.create({
      data: { name: "AI_CONNECTED", userId: u, at: at("2026-12-08T12:05:00Z") },
    });
  }
  for (const [i, u] of C.slice(0, 8).entries()) {
    await db.funnelEvent.create({
      data: {
        name: "FIRST_BOARD_SEEN",
        userId: u,
        at: at(i === 7 ? "2026-12-08T12:30:00Z" : "2026-12-08T12:10:00Z"),
      },
    });
  }
  await db.funnelEvent.create({
    data: { name: "FIRST_BOARD_SEEN", userId: staff, at: at("2026-12-08T12:10:00Z") },
  });

  // Quality. 12 Anthropic post-its (10 for C, 2 for A) on 10/12, one failed analysis.
  const anthropic: string[] = [];
  for (const [i, u] of [...C, A[3], A[4]].entries()) {
    anthropic.push(
      (await note(u, "GOOD_TO_KNOW", "2026-12-10", "ANTHROPIC", { failed: i === 0 })).threadId,
    );
  }
  // OpenAI: 2 ignored entries, one of them a failed analysis.
  const bNote = await note(B[0], "SKIPPED", "2026-12-10", "OPENAI");
  // B[0]'s old follow-up (sent before the period) got an answer this week, by email: a loop
  // closed by someone who didn't open Pinbox this week.
  await db.followUp.create({
    data: {
      userId: B[0],
      noteId: bNote.noteId,
      threadId: bNote.threadId,
      sentAt: at("2026-11-01T12:00:00Z"),
      waitFor: "o contrato",
      recipientEmail: "contato@cliente.example",
      dueAt: at("2026-11-04T12:00:00Z"),
      outcome: "ANSWERED",
      answeredAt: at("2026-12-15T12:00:00Z"),
    },
  });
  await note(B[1], "SKIPPED", "2026-12-10", "OPENAI", { failed: true });
  for (const [threadId, reasons] of [
    [anthropic[0], ["WRONG_CATEGORY"]],
    [anthropic[1], ["WRONG_CATEGORY", "BAD_SUMMARY"]],
    [anthropic[2], ["OUT_OF_PERIOD"]],
  ] as const) {
    await db.feedbackEvent.create({
      data: {
        userId: C[0],
        threadId,
        kind: "REJECTED",
        category: "GOOD_TO_KNOW",
        reasons: [...reasons],
        createdAt: at("2026-12-11T12:00:00Z"),
      },
    });
  }
  await db.feedbackEvent.create({
    data: {
      userId: B[0],
      kind: "SHOULD_BE_ON_BOARD",
      category: "SKIPPED",
      createdAt: at("2026-12-11T12:00:00Z"),
    },
  });
  // Staff's post-it, rejection and failed analysis count nowhere.
  const staffNote = await note(staff, "GOOD_TO_KNOW", "2026-12-10", "ANTHROPIC", { failed: true });
  await db.feedbackEvent.create({
    data: {
      userId: staff,
      threadId: staffNote.threadId,
      kind: "REJECTED",
      category: "GOOD_TO_KNOW",
      reasons: ["OUT_OF_PERIOD"],
      createdAt: at("2026-12-11T12:00:00Z"),
    },
  });

  // Operations, last 24 h.
  for (const [hours, ms] of [
    [3, 60],
    [5, 120],
  ] as const) {
    const t = await thread(C[0]);
    await db.thread.update({
      where: { id: t.id },
      data: { analyzedAt: new Date(hoursAgo(hours).getTime() + ms * 60_000) },
    });
    await db.messageMeta.create({
      data: {
        userId: C[0],
        threadId: t.id,
        gmailMessageId: `m${++seq}`,
        sentAt: hoursAgo(hours),
        fromEmail: "contato@cliente.example",
        isFromUser: false,
        createdAt: hoursAgo(hours),
      },
    });
    // The user's own message in the same thread doesn't count.
    await db.messageMeta.create({
      data: {
        userId: C[0],
        threadId: t.id,
        gmailMessageId: `m${++seq}`,
        sentAt: hoursAgo(hours + 10),
        fromEmail: "pessoa@exemplo.com.br",
        isFromUser: true,
        createdAt: hoursAgo(hours),
      },
    });
  }
  const minute = (h: number) => new Date(Math.floor(hoursAgo(h).getTime() / 60_000) * 60_000);
  await db.gmailApiMinute.createMany({
    data: [
      { userId: C[0], minute: minute(2), calls: 100, errors: 5, units: 3_000 },
      { userId: C[1], minute: minute(2), calls: 100, errors: 0, units: 600 },
      { userId: C[0], minute: minute(48), calls: 1_000, errors: 1_000, units: 6_000 },
      { userId: staff, minute: minute(2), calls: 100, errors: 100, units: 6_000 },
    ],
  });
  for (const [userId, latencyMs] of [
    [C[0], 1_000],
    [C[1], 3_000],
    [staff, 90_000],
  ] as const) {
    await db.llmCall.create({
      data: {
        userId,
        purpose: "CLASSIFY",
        provider: "ANTHROPIC",
        model: "m",
        tokensIn: 1_000,
        tokensOut: 500,
        latencyMs,
        ok: true,
        createdAt: hoursAgo(1),
      },
    });
  }

  m30 = await loadMetrics(db, NOW, 30);
  m7 = await loadMetrics(db, NOW, 7);
});
afterAll(() => db.$disconnect());

describe("North Star and weekly actives (3.3; req. 14, 15; D137, D142, D143)", () => {
  it("counts people who closed a loop this week and last week, staff left out", () => {
    expect(m30.northStar).toMatchObject({ thisWeek: 6, lastWeek: 6, change: 0 });
    // B[0] closed one by email without opening Pinbox: 5 of the 10 actives closed one.
    expect(m30.northStar.shareOfActives).toBeCloseTo(5 / 10);
    expect(m30.northStar.weeks).toHaveLength(12);
    expect(m30.northStar.weeks.slice(-2)).toEqual([6, 6]);
  });

  it("counts this week's actives, the change and the connected accounts", () => {
    // Last week: B (9) and half of C (5); this week: C (10). Connected: 31 − 2 − 1.
    expect(m30.actives).toEqual({ thisWeek: 10, change: -4, connected: 28 });
  });
});

describe("acquisition (3.4; req. 15, 16; D133, D144)", () => {
  it("builds the funnel from tab sessions, then from signups", () => {
    const a = m30.acquisition;
    expect(a.visits).toBe(20);
    expect(a.bars.map((b) => [b.step, b.count])).toEqual([
      ["clicked", 8],
      ["granted", 10],
      ["aiConnected", 9],
      ["firstBoard", 8],
    ]);
    expect(a.bars[0].rate).toBeCloseTo(0.4);
    expect(a.bars[3].rate).toBeCloseTo(8 / 9);
    // 8/9 from "Conectaram uma IA" to "Viram o primeiro quadro".
    expect(a.biggestDrop).toBe("firstBoard");
  });

  it("counts signups, refusals by tab, time to the first board and activation", () => {
    const a = m30.acquisition;
    expect(a.signups).toBe(10);
    expect(a.refusals).toBe(2);
    expect(a.minutesToFirstBoard).toBe(10);
    expect(a.activation).toEqual({ eligible: 8, activated: 3, rate: 3 / 8 });
  });

  it("leaves out signups before the period", () => {
    expect(m7.acquisition.signups).toBe(0);
    expect(m7.acquisition.activation.eligible).toBe(0);
  });
});

describe("retention (3.5; req. 17; D131, D139, D140)", () => {
  it("shows 8 signup weeks, hides the cohort under 10 and marks unfinished weeks", () => {
    const rows = m30.retention.cohorts;
    expect(rows.map((r) => r.week)).toEqual([
      "2026-10-26",
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(rows[0].cohort).toEqual({
      hidden: false,
      value: {
        people: 12,
        cells: [
          { future: false, share: 1 },
          { future: false, share: 0.5 },
          { future: false, share: 0.25 },
          { future: true },
        ],
      },
    });
    expect(rows[2].cohort).toEqual({ hidden: true });
    expect(rows[6].cohort).toEqual({
      hidden: false,
      value: {
        people: 10,
        cells: [{ future: true }, { future: true }, { future: true }, { future: true }],
      },
    });
    // An empty week is a cohort of 0: hidden too.
    expect(rows[1].cohort).toEqual({ hidden: true });
  });

  it("weights week-4 retention over visible cohorts only, and counts the exits", () => {
    expect(m30.retention.week4).toBeCloseTo(3 / 12);
    expect(m30.retention).toMatchObject({ disconnected: 1, deleted: 1, needsReconnect: 1 });
  });
});

describe("AI quality (3.6; req. 18; D138)", () => {
  it("applies PRD 0004's formula over everyone but staff", () => {
    const q = m30.quality;
    // 12 post-its + 2 cycles started; 3 rejected.
    expect(q).toMatchObject({ created: 14, rejected: 3 });
    expect(q.hitRate).toBeCloseTo(1 - 3 / 14);
    // 1 rescued of 2 ignored + 1 rescued.
    expect(q.rescuedPerThousand).toBeCloseTo((1 / 3) * 1000);
    // Analyses: 12 Anthropic, 2 skipped, 2 follow-up notes; 2 failed.
    expect(q).toMatchObject({ analyses: 16, failed: 2 });
  });

  it("gives each reason's share of the reasons", () => {
    expect(m30.quality.reasons).toEqual([
      { reason: "WRONG_CATEGORY", count: 2, share: 2 / 4 },
      { reason: "BAD_SUMMARY", count: 1, share: 1 / 4 },
      { reason: "OUT_OF_PERIOD", count: 1, share: 1 / 4 },
    ]);
  });

  it("shows providers with 10+ users and hides the pooled rest under 10", () => {
    const rows = m30.quality.providers;
    expect(rows.map((r) => r.provider)).toEqual(["ANTHROPIC", "OPENAI", "OTHERS"]);
    expect(rows[0].row).toEqual({
      hidden: false,
      value: { users: 12, failedRate: 1 / 12, hitRate: 1 - 3 / 12 },
    });
    expect(rows[1].row).toMatchObject({ hidden: false, value: { users: 11 } });
    // Gemini 4 + Ollama 3 = 7: still under 10.
    expect(rows[2].row).toEqual({ hidden: true });
  });
});

describe("value (3.7; req. 19; D145)", () => {
  it("takes the median weekly Tempo de volta of the period's active people", () => {
    // 7 days: the 10 people of C were active, each with 10 minutes on 10/12.
    expect(m7.value.minutesPerUserWeek).toBeCloseTo(10);
  });

  it("gives the follow-ups answered and PRD 0005's mean time to an answer", () => {
    expect(m30.value).toMatchObject({ started: 2, answered: 1, answeredRate: 0.5 });
    // 10/12 12:00 → 15/12 00:00 = 4.5 days.
    expect(m30.value.meanAnswerDays).toBe(4.5);
  });
});

describe("operations (3.8; req. 20; D146–D149)", () => {
  it("counts every Google grant, those who left included", () => {
    expect(m30.operations.grants).toBe(33);
  });

  it("measures the sync delay of others' messages over the last 24 h", () => {
    expect(m30.operations.syncDelay!.medianMinutes).toBeCloseTo(90);
    expect(m30.operations.syncDelay!.p95Minutes).toBeCloseTo(117);
  });

  it("reads Gmail errors and quota, tokens per active person and analysis time", () => {
    const o = m30.operations;
    expect(o.gmailErrorRate).toBeCloseTo(5 / 200);
    expect(o.gmailQuotaUsed).toBeCloseTo(0.5);
    // 3,000 tokens ÷ the 10 people active yesterday.
    expect(o.tokensPerActiveUser).toBeCloseTo(300);
    expect(o.analysisMedianMs).toBe(2_000);
  });

  it("reads the job queue, or says it can't", () => {
    for (const value of [m30.operations.queued, m30.operations.failedJobs]) {
      expect(value === null || Number.isInteger(value)).toBe(true);
    }
  });
});

describe("staff count nowhere (3.1, D162)", () => {
  it("leaves no number that only staff could have produced", () => {
    // The staff member's activity, loop, rejection, failed analysis, Gmail minute and
    // 90-second call would show in the numbers above; this one checks the rest.
    expect(m30.retention.cohorts[0].cohort).toMatchObject({ value: { people: 12 } });
    // The staff member's OUT_OF_PERIOD rejection isn't the one counted.
    expect(m30.quality.reasons.find((r) => r.reason === "OUT_OF_PERIOD")!.count).toBe(1);
  });

  it("returns nothing that names a person or a mailbox", () => {
    const text = JSON.stringify([m30, m7]);
    for (const secret of [
      "exemplo.com.br",
      "secreto",
      "cliente.example",
      staff,
      ...A,
      ...B,
      ...C,
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
