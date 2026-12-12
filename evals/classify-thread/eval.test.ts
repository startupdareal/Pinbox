import { describe, expect, it } from "vitest";
import { buildClassifyPrompt } from "@/server/analysis/classify-prompt";
import { CATEGORIES, SKIP_REASONS, threadAnalysisSchema } from "@/server/analysis/thread-analysis";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { cases, EVAL_NOW, EVAL_USER } from "./cases";
import { awaitingAllowedFor, labelAnswer, runEval } from "./run";
import { buildReport, formatReport, scoreCase, type CaseResult } from "./score";

describe("the labeled set (task 5.6)", () => {
  it("has about 20 cases with unique ids", () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it("covers every category with at least three cases", () => {
    for (const category of CATEGORIES) {
      expect(cases.filter((c) => c.expected.category === category).length).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it("covers every skip reason", () => {
    const covered = new Set(cases.map((c) => c.expected.skip_reason).filter(Boolean));
    expect([...covered].sort()).toEqual([...SKIP_REASONS].sort());
  });

  it("labels only what belongs to the category", () => {
    for (const { id, expected } of cases) {
      expect([id, expected.category === "skipped"]).toEqual([id, !!expected.skip_reason]);
      if (expected.action_kind) expect([id, expected.category]).toEqual([id, "needs_action"]);
    }
  });

  it("uses only made-up addresses", () => {
    const addresses = cases.flatMap((c) =>
      c.messages.flatMap((m) => [m.from, ...m.to, ...m.cc].map((a) => a.email)),
    );
    for (const address of addresses) {
      expect(address).toMatch(/@example\.(com|com\.br|org)$/);
    }
  });

  it("has messages sent before the eval's 'now', and marks the user's own", () => {
    for (const c of cases) {
      for (const m of c.messages) {
        expect(m.sentAt.getTime()).toBeLessThan(EVAL_NOW.getTime());
        expect(m.isFromUser).toBe(m.from.email === EVAL_USER);
      }
    }
  });

  it("renders every case into the real prompt", () => {
    for (const c of cases) {
      const prompt = buildClassifyPrompt({
        subject: c.subject,
        messages: c.messages,
        userEmail: EVAL_USER,
        aiLanguage: "PT_BR",
        timeZone: "America/Sao_Paulo",
        now: EVAL_NOW,
      });
      expect(prompt.omitted).toBe(0);
      expect(prompt.prompt).toContain(c.subject);
    }
  });

  it("offers awaiting_reply only where the pre-filter would (PRD 0005 req. 7)", () => {
    for (const c of cases) {
      const last = [...c.messages].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime()).at(-1)!;
      expect([c.id, awaitingAllowedFor(c)]).toEqual([c.id, last.isFromUser]);
    }
    // Sent emails that ask nothing are there too, so the classifier has to tell them apart.
    const sentNoQuestion = cases.filter(
      (c) => awaitingAllowedFor(c) && c.expected.category !== "awaiting_reply",
    );
    expect(sentNoQuestion.length).toBeGreaterThanOrEqual(4);
  });

  it("has a valid answer for every label (the --dry-run answers)", () => {
    for (const c of cases)
      expect(threadAnalysisSchema.safeParse(labelAnswer(c)).success).toBe(true);
  });
});

const result = (overrides: Partial<CaseResult> = {}): CaseResult => ({
  id: "c",
  expected: { category: "needs_action", action_kind: "pay", due_date: "2026-12-15" },
  actual: {
    category: "needs_action",
    skip_reason: null,
    action_kind: "pay",
    due_date: "2026-12-15",
  },
  ...overrides,
});

describe("scoring", () => {
  it("checks the details the case states, when the category is right", () => {
    expect(scoreCase(result())).toEqual({
      id: "c",
      category: true,
      actionKind: true,
      dueDate: true,
    });
    expect(
      scoreCase(
        result({
          actual: {
            category: "needs_action",
            skip_reason: null,
            action_kind: "form",
            due_date: null,
          },
        }),
      ),
    ).toEqual({ id: "c", category: true, actionKind: false, dueDate: false });
  });

  it("checks the event starts when the case lists them, in any order", () => {
    const expected = {
      category: "needs_reply" as const,
      events: ["2026-12-10T10:00", "2026-12-15"],
    };
    const actual = (starts: string[]) => ({
      category: "needs_reply" as const,
      skip_reason: null,
      action_kind: null,
      due_date: null,
      events: starts.map((start) => ({
        title: "x",
        start,
        end: null,
        all_day: start.length === 10,
        location: null,
        participants: [],
        status: "confirmed" as const,
        reason: "x",
      })),
    });
    expect(
      scoreCase({ id: "e", expected, actual: actual(["2026-12-15", "2026-12-10T10:00:00"]) })
        .events,
    ).toBe(true);
    expect(scoreCase({ id: "e", expected, actual: actual(["2026-12-15"]) }).events).toBe(false);
    expect(
      scoreCase({ id: "e", expected: { category: "needs_reply", events: [] }, actual: actual([]) })
        .events,
    ).toBe(true);
    const report = buildReport([{ id: "e", expected, actual: actual(["2026-12-15"]) }]);
    expect(report.events).toEqual({ right: 0, total: 1 });
    expect(report.misses[0].got).toBe("needs_reply (events: 2026-12-15)");
  });

  it("counts a wrong category once, without scoring the details", () => {
    expect(
      scoreCase(
        result({
          actual: {
            category: "deadline",
            skip_reason: null,
            action_kind: null,
            due_date: "2026-12-15",
          },
        }),
      ),
    ).toEqual({ id: "c", category: false });
    expect(scoreCase(result({ actual: null, error: "INVALID_OUTPUT" }))).toEqual({
      id: "c",
      category: false,
    });
  });

  it("reports accuracy per expected category, and lists the misses", () => {
    const report = buildReport([
      result({ id: "a" }),
      result({ id: "b", actual: null, error: "INVALID_OUTPUT" }),
      {
        id: "s",
        expected: { category: "skipped", skip_reason: "promotion" },
        actual: {
          category: "skipped",
          skip_reason: "newsletter",
          action_kind: null,
          due_date: null,
        },
      },
    ]);
    expect(report.byCategory.needs_action).toEqual({ right: 1, total: 2 });
    expect(report.byCategory.skipped).toEqual({ right: 1, total: 1 });
    expect(report.byCategory.deadline).toEqual({ right: 0, total: 0 });
    expect(report.overall).toEqual({ right: 2, total: 3 });
    expect(report.skipReason).toEqual({ right: 0, total: 1 });
    expect(report.misses).toEqual([
      { id: "b", expected: "needs_action (pay, 2026-12-15)", got: "no answer (INVALID_OUTPUT)" },
      { id: "s", expected: "skipped (promotion)", got: "skipped (newsletter)" },
    ]);
    const text = formatReport(report, "heading");
    expect(text).toContain("needs_action    50%  (1/2)");
    expect(text).toContain("deadline          –  (0/0)");
    expect(text).toContain("s: expected skipped (promotion), got skipped (newsletter)");
  });
});

describe("runEval", () => {
  const connection = { provider: "OLLAMA" as const, model: "fake" };

  it("scores the model's answers through the real gateway", async () => {
    const [reply, action] = [cases[0], cases.find((c) => c.id === "action-pay-bill")!];
    const wrong = { ...labelAnswer(action), category: "deadline", task: null, action_kind: null };
    const adapter = createFakeAdapter([JSON.stringify(labelAnswer(reply)), JSON.stringify(wrong)]);
    const { results } = await runEval({
      selected: [reply, action],
      connection,
      adapters: { OLLAMA: adapter },
    });
    expect(buildReport(results).overall).toEqual({ right: 1, total: 2 });
    expect(adapter.calls[0].request.schemaName).toBe("thread_analysis");
  });

  it("counts two invalid answers as a miss and goes on", async () => {
    const [a, b] = cases;
    const adapter = createFakeAdapter(["no", "still no", JSON.stringify(labelAnswer(b))]);
    const { results } = await runEval({
      selected: [a, b],
      connection,
      adapters: { OLLAMA: adapter },
    });
    expect(results.map((r) => r.error ?? "ok")).toEqual(["INVALID_OUTPUT", "ok"]);
  });

  it("stops at an auth error instead of failing every case", async () => {
    const adapter = createFakeAdapter([new LlmError("AUTH", "bad key")]);
    await expect(
      runEval({ selected: cases.slice(0, 3), connection, adapters: { OLLAMA: adapter } }),
    ).rejects.toMatchObject({ kind: "AUTH" });
  });
});
