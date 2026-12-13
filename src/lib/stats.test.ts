import { describe, expect, it } from "vitest";
import {
  awaitingTotals,
  summarizeClosedConversations,
  type AwaitingCycle,
  type AwaitingNudge,
  formatPercent,
  formatSeconds,
  parseStatsPeriod,
  parseStatsTab,
  rejectionWhen,
  statsRange,
  boardWeek,
  createdByCategory,
  summarizeCoverage,
  summarizeTrust,
  summarizeRejections,
  type RejectionEvent,
  statsUrl,
  weekdayDayMonth,
} from "./stats";

describe("Stats URL state (D52)", () => {
  it("reads the period and the tab, with 7 dias and Visão geral by default", () => {
    expect(parseStatsPeriod(undefined)).toBe("7");
    expect(parseStatsPeriod("30")).toBe("30");
    expect(parseStatsPeriod(["tudo", "7"])).toBe("tudo");
    expect(parseStatsPeriod("90")).toBe("7");
    expect(parseStatsTab("rejeitados")).toBe("rejeitados");
    expect(parseStatsTab("x")).toBe("visao-geral");
  });

  it("keeps the defaults out of the URL", () => {
    expect(statsUrl("7", "visao-geral")).toBe("/stats");
    expect(statsUrl("30", "rejeitados")).toBe("/stats?periodo=30&aba=rejeitados");
    expect(statsUrl("tudo", "visao-geral")).toBe("/stats?periodo=tudo");
  });
});

describe("statsRange (req. 21)", () => {
  it("ends today and counts back 7 or 30 days", () => {
    expect(statsRange("7", "2026-12-11", null)).toEqual({
      from: "2026-12-05",
      to: "2026-12-11",
      bucket: "day",
      days: 7,
    });
    expect(statsRange("30", "2026-12-11", "2026-12-01").from).toBe("2026-11-12");
  });

  it("starts 'Desde o início' on the first sync's day, in weeks", () => {
    expect(statsRange("tudo", "2026-12-11", "2026-11-02")).toEqual({
      from: "2026-11-02",
      to: "2026-12-11",
      bucket: "week",
      days: 40,
    });
    expect(statsRange("tudo", "2026-12-11", null).from).toBe("2026-12-11");
  });
});

describe("formatting", () => {
  it("writes days, shares and seconds in pt-BR", () => {
    expect(weekdayDayMonth("2026-12-03")).toBe("Qui 03/12");
    expect(formatPercent(4, 42)).toBe("9,5%");
    expect(formatPercent(1, 0)).toBe("0,0%");
    expect(formatSeconds(2400)).toBe("2,4 s");
  });
});

describe("summarizeRejections (req. 37–39, D43)", () => {
  const event = (
    category: RejectionEvent["category"],
    reasons: RejectionEvent["reasons"],
    i: number,
  ): RejectionEvent => ({
    id: `e${i}`,
    at: `2026-12-${String(10 - (i % 9)).padStart(2, "0")}T12:00:00Z`,
    category,
    reasons,
    legacy: reasons.length === 0,
    threadId: `t${i}`,
    title: `Post-it ${i}`,
  });
  // Post-its created in the period, by current category, rejected ones included (D81).
  const groups = createdByCategory([
    { category: "NEEDS_REPLY", status: "OPEN", count: 38 },
    { category: "NEEDS_REPLY", status: "REJECTED", count: 4 },
    { category: "DEADLINE", status: "DONE", count: 10 },
    { category: "SKIPPED", status: "OPEN", count: 900 },
  ]);

  it("counts reasons, the matrix, the rates and the old rejections", () => {
    const events = [
      event("NEEDS_REPLY", ["WRONG_CATEGORY", "BAD_SUMMARY"], 1),
      event("NEEDS_REPLY", ["BAD_SUMMARY"], 2),
      event("NEEDS_REPLY", [], 3), // NOT_IMPORTANT, from before v2
      event("NEEDS_REPLY", ["OUT_OF_PERIOD"], 4),
      event("DEADLINE", ["WRONG_CATEGORY"], 5),
    ];
    const result = summarizeRejections(events, groups);
    expect(result.total).toBe(5);
    expect(result.legacy).toBe(1);
    expect(result.postIts).toBe(52);
    expect(result.reasonCounts).toEqual({ WRONG_CATEGORY: 2, BAD_SUMMARY: 2, OUT_OF_PERIOD: 1 });
    expect(result.marks).toBe(5);
    expect(result.matrix.NEEDS_REPLY).toEqual({
      WRONG_CATEGORY: 1,
      BAD_SUMMARY: 2,
      OUT_OF_PERIOD: 1,
    });
    // The old one counts in the rate, but in no reason column.
    expect(result.byCategory.NEEDS_REPLY).toEqual({ rejected: 4, postIts: 42 });
    expect(result.byCategory.DEADLINE).toEqual({ rejected: 1, postIts: 10 });
    expect(result.byCategory.GOOD_TO_KNOW).toEqual({ rejected: 0, postIts: 0 });
  });

  it("keeps the 20 newest", () => {
    const events = Array.from({ length: 25 }, (_, i) => event("DEADLINE", ["BAD_SUMMARY"], i));
    const result = summarizeRejections(events, groups);
    expect(result.recent).toHaveLength(20);
    expect(result.recent[0].id).toBe("e0");
  });
});

describe("rejectionWhen (req. 39)", () => {
  const now = new Date("2026-12-11T18:00:00Z"); // Friday 15:00 in São Paulo
  const tz = "America/Sao_Paulo";
  it("says how long ago in the user's time zone", () => {
    expect(rejectionWhen(new Date("2026-12-11T17:20:00Z"), now, tz)).toBe("Agora há pouco");
    expect(rejectionWhen(new Date("2026-12-11T12:00:00Z"), now, tz)).toBe("Hoje");
    // 01:00 UTC on Dec 11 is still Dec 10 in São Paulo.
    expect(rejectionWhen(new Date("2026-12-11T01:00:00Z"), now, tz)).toBe("Ontem");
    expect(rejectionWhen(new Date("2026-12-07T12:00:00Z"), now, tz)).toBe("Seg 07/12");
  });
});

describe("statsRange: the daily mean's days (PRD 0004 req. 10, D79–D80)", () => {
  it("counts from the first day with data when it falls inside the period", () => {
    // First email read 3 days ago: "≈ N min por dia" divides by 3, not 7.
    expect(statsRange("7", "2026-12-11", "2026-12-09")).toMatchObject({
      from: "2026-12-05",
      days: 3,
    });
    expect(statsRange("30", "2026-12-11", "2026-12-11").days).toBe(1);
  });

  it("uses the whole period once data started before it, or with no data at all", () => {
    expect(statsRange("7", "2026-12-11", "2026-11-01").days).toBe(7);
    expect(statsRange("30", "2026-12-11", null).days).toBe(30);
  });

  it("starts 'Desde o início' on the first day with data", () => {
    expect(statsRange("tudo", "2026-12-11", "2026-12-01")).toMatchObject({
      from: "2026-12-01",
      days: 11,
    });
  });
});

describe("summarizeCoverage (PRD 0004 req. 17–18, D81–D82)", () => {
  const counts = [
    { category: "NEEDS_REPLY", status: "OPEN", count: 3 },
    { category: "NEEDS_REPLY", status: "DONE", count: 15 },
    { category: "NEEDS_REPLY", status: "REJECTED", count: 2 },
    { category: "DEADLINE", status: "EXPIRED", count: 1 },
    { category: "DEADLINE", status: "DONE", count: 8 },
    { category: "GOOD_TO_KNOW", status: "DONE", count: 6 },
    { category: "SKIPPED", status: "OPEN", count: 900 },
  ] as const;

  it("counts valid post-its per category and the resolved ones; rejected and ignored stay out", () => {
    const all = ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE", "GOOD_TO_KNOW"] as const;
    const result = summarizeCoverage(counts, all, 7);
    expect(result.byCategory.NEEDS_REPLY).toEqual({ postIts: 18, resolved: 15 });
    expect(result.byCategory.DEADLINE).toEqual({ postIts: 9, resolved: 8 });
    expect(result.byCategory.NEEDS_ACTION).toEqual({ postIts: 0, resolved: 0 });
    expect([result.postIts, result.resolved, result.dates]).toEqual([33, 29, 7]);
  });

  it("hides a category switched off in Settings, and the sum follows the tiles shown", () => {
    const result = summarizeCoverage(counts, ["NEEDS_REPLY", "DEADLINE"], 0);
    expect(result.shown).toEqual(["NEEDS_REPLY", "DEADLINE"]);
    expect([result.postIts, result.resolved]).toEqual([27, 23]);
  });
});

describe("summarizeTrust (PRD 0004 req. 20–21, D43, D81)", () => {
  const counts = [
    { category: "NEEDS_REPLY", status: "OPEN", count: 60 },
    { category: "DEADLINE", status: "REJECTED", count: 4 },
    { category: "SKIPPED", status: "OPEN", count: 900 },
  ] as const;

  it("divides the rejections by the post-its created, rejected ones included", () => {
    const trust = summarizeTrust({ counts, rejected: 4, rescued: 2, ignored: 900 });
    expect(trust.created).toBe(64);
    expect(trust.hitRate).toBeCloseTo(60 / 64);
    expect(trust.ignoredSeen).toBe(902);
    expect(trust.fewData).toBe(false);
  });

  it("gives '—' with no post-it created, and never goes below 0", () => {
    expect(summarizeTrust({ counts: [], rejected: 2, rescued: 0, ignored: 0 }).hitRate).toBeNull();
    // D43: rejections counted by click date can outnumber the period's new post-its.
    const few = [{ category: "NEEDS_REPLY", status: "OPEN", count: 2 }] as const;
    expect(summarizeTrust({ counts: few, rejected: 5, rescued: 0, ignored: 0 }).hitRate).toBe(0);
  });

  it("flags fewer than 30 post-its created (req. 21)", () => {
    const some = [{ category: "NEEDS_REPLY", status: "OPEN", count: 29 }] as const;
    expect(summarizeTrust({ counts: some, rejected: 0, rescued: 0, ignored: 0 }).fewData).toBe(
      true,
    );
  });
});

describe("boardWeek (PRD 0004 req. 29)", () => {
  it("takes Tempo de volta, created and rejected from the 7-day Stats", () => {
    expect(boardWeek({ ledger: { total: 292 }, trust: { created: 55, rejected: 3 } })).toEqual({
      minutes: 292,
      postIts: 55,
      rejected: 3,
    });
  });

  it("hides the line when no post-it was created in the 7 days", () => {
    expect(boardWeek({ ledger: { total: 4 }, trust: { created: 0, rejected: 0 } })).toBeNull();
  });
});

describe("Rejeitados and 'Post-its certeiros' share one denominator (PRD 0004 req. 28)", () => {
  it("divides both by the post-its created, rejected ones included", () => {
    const counts = [
      { category: "NEEDS_REPLY", status: "OPEN", count: 30 },
      { category: "NEEDS_REPLY", status: "REJECTED", count: 3 },
      { category: "DEADLINE", status: "DONE", count: 8 },
      { category: "SKIPPED", status: "OPEN", count: 400 },
    ] as const;
    const rejections = summarizeRejections([], createdByCategory(counts));
    const trust = summarizeTrust({ counts, rejected: 3, rescued: 0, ignored: 400 });
    expect(rejections.postIts).toBe(trust.created);
    expect(rejections.byCategory.NEEDS_REPLY.postIts).toBe(33);
  });
});

// ─── "Aguardando resposta" (PRD 0005 req. 35–39, D96, D108) ──────────────────

describe("awaitingTotals (PRD 0005 req. 35–36, D96)", () => {
  const range = { from: "2026-12-05", to: "2026-12-11" };
  const at = (iso: string) => new Date(iso);
  const cycle = (
    id: string,
    sent: string,
    outcome: AwaitingCycle["outcome"],
    answered: string | null = null,
    lastNudge: string | null = null,
  ): AwaitingCycle => ({
    id,
    sentDay: sent.slice(0, 10),
    sentAt: at(sent),
    outcome,
    answeredAt: answered ? at(answered) : null,
    lastNudgeAt: lastNudge ? at(lastNudge) : null,
  });
  const nudge = (followUpId: string, iso: string): AwaitingNudge => ({
    followUpId,
    at: at(iso),
    day: iso.slice(0, 10),
  });

  it("counts the cycles sent in the period, answered and closed; CLOSED_BY_USER isn't answered", () => {
    const totals = awaitingTotals(
      [
        cycle("a", "2026-12-05T12:00:00Z", "ANSWERED", "2026-12-07T12:00:00Z"),
        cycle("b", "2026-12-06T12:00:00Z", "CLOSED_BY_USER"),
        cycle("c", "2026-12-08T12:00:00Z", "OPEN"),
        cycle("d", "2026-12-09T12:00:00Z", "REJECTED"),
        cycle("old", "2026-11-20T12:00:00Z", "ANSWERED", "2026-12-06T12:00:00Z"),
      ],
      [],
      range,
    );
    expect(totals).toMatchObject({ started: 4, answered: 1, closedByUser: 1, answerCount: 1 });
  });

  it("measures the answer from the last follow-up, or from the email without one", () => {
    const totals = awaitingTotals(
      [
        cycle("a", "2026-12-05T12:00:00Z", "ANSWERED", "2026-12-07T12:00:00Z"), // 2 days
        cycle(
          "b",
          "2026-12-05T12:00:00Z",
          "ANSWERED",
          "2026-12-10T00:00:00Z",
          "2026-12-09T00:00:00Z",
        ), // 1 day after the follow-up
      ],
      [],
      range,
    );
    expect(summarizeClosedConversations(totals).meanAnswerDays).toBe(1.5);
  });

  it("counts a follow-up as worked when the reply came within 7 days, and only the last one", () => {
    const cycles = [
      cycle("a", "2026-12-01T12:00:00Z", "ANSWERED", "2026-12-09T12:00:00Z"),
      cycle("b", "2026-12-01T12:00:00Z", "ANSWERED", "2026-12-20T12:00:00Z"),
      cycle("c", "2026-12-01T12:00:00Z", "OPEN"),
    ];
    const totals = awaitingTotals(
      cycles,
      [
        nudge("a", "2026-12-05T12:00:00Z"), // a later one came before the reply
        nudge("a", "2026-12-08T12:00:00Z"), // worked
        nudge("b", "2026-12-06T12:00:00Z"), // the reply came 14 days later
        nudge("c", "2026-12-10T12:00:00Z"), // no reply yet
        nudge("a", "2026-11-28T12:00:00Z"), // before the period
      ],
      range,
    );
    expect([totals.nudgesMade, totals.nudgesWorked]).toEqual([4, 1]);
    // The cycles were sent before the period: they don't count as started.
    expect(totals.started).toBe(0);
  });

  it("a follow-up after the reply never worked", () => {
    const totals = awaitingTotals(
      [cycle("a", "2026-12-05T12:00:00Z", "ANSWERED", "2026-12-06T12:00:00Z")],
      [nudge("a", "2026-12-07T12:00:00Z")],
      range,
    );
    expect(totals.nudgesWorked).toBe(0);
  });
});

describe("summarizeClosedConversations (PRD 0005 req. 36)", () => {
  const totals = {
    started: 11,
    answered: 8,
    closedByUser: 1,
    nudgesMade: 17,
    nudgesWorked: 12,
    answerMs: 8 * 2.1 * 86_400_000,
    answerCount: 8,
  };

  it("gives the design's sample: 8 de 11, 12 de 17 and 2,1 dias", () => {
    expect(summarizeClosedConversations(totals)).toEqual({
      started: 11,
      answered: 8,
      nudgesMade: 17,
      nudgesWorked: 12,
      fewNudges: false,
      meanAnswerDays: 2.1,
    });
  });

  it("flags fewer than 5 follow-ups, and has no mean without answers", () => {
    const few = summarizeClosedConversations({
      ...totals,
      answered: 0,
      nudgesMade: 4,
      nudgesWorked: 3,
      answerMs: 0,
      answerCount: 0,
    });
    expect(few.fewNudges).toBe(true);
    expect(few.meanAnswerDays).toBeNull();
  });
});

describe("Aguardando in Coverage, Trust and Rejeitados (PRD 0005 req. 35, 38–39, D108)", () => {
  const counts = [
    { category: "NEEDS_REPLY", status: "OPEN", count: 10 },
    { category: "NEEDS_REPLY", status: "DONE", count: 1 },
    { category: "AWAITING_REPLY", status: "OPEN", count: 7 },
  ] as const;
  const all = ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE", "GOOD_TO_KNOW"] as const;
  const cycles = {
    started: 12,
    answered: 8,
    closedByUser: 2,
    nudgesMade: 0,
    nudgesWorked: 0,
    answerMs: 0,
    answerCount: 0,
  };

  it("adds the fifth tile and counts answered and closed cycles as resolved", () => {
    const coverage = summarizeCoverage(counts, all, 0, cycles);
    expect(coverage.awaiting).toEqual({ started: 12, answered: 8 });
    expect(coverage.byCategory.NEEDS_REPLY.postIts).toBe(11);
    expect([coverage.postIts, coverage.resolved]).toEqual([11 + 12, 1 + 8 + 2]);
    expect(summarizeCoverage(counts, all, 0, null).awaiting).toBeNull();
  });

  it("'created' counts cycles instead of Aguardando notes: 1 de 11 + 1 = 1 de 12", () => {
    const trust = summarizeTrust({
      counts: [{ category: "NEEDS_REPLY", status: "OPEN", count: 11 }],
      rejected: 1,
      rescued: 0,
      ignored: 0,
      cyclesStarted: 1,
    });
    expect(trust.created).toBe(12);
  });

  it("puts Aguardando rejections in their own row, divided by the cycles started", () => {
    const result = summarizeRejections(
      [
        {
          id: "e1",
          at: "2026-12-10T12:00:00Z",
          category: "AWAITING_REPLY",
          reasons: ["WRONG_CATEGORY"],
          legacy: false,
          threadId: "t1",
          title: "Proposta",
        },
      ],
      createdByCategory(counts),
      12,
    );
    expect(result.byCategory.AWAITING_REPLY).toEqual({ rejected: 1, postIts: 12 });
    expect(result.matrix.AWAITING_REPLY.WRONG_CATEGORY).toBe(1);
    expect(result.postIts).toBe(11 + 12);
  });
});
