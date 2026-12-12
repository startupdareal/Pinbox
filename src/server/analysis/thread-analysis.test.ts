import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ActionKind, NoteCategory, SkipReason } from "@/generated/prisma/enums";
import {
  ACTION_KINDS,
  actionKindToDb,
  analysisSchema,
  CATEGORIES,
  categoryToDb,
  cutWaitFor,
  EVENTS_MAX,
  normalizeAnalysis,
  SKIP_REASONS,
  skipReasonToDb,
  SUMMARY_MAX,
  TASK_MAX,
  threadAnalysisSchema,
  TITLE_MAX,
  type ThreadAnalysis,
} from "./thread-analysis";

const valid: ThreadAnalysis = {
  category: "needs_reply",
  skip_reason: null,
  title: "Ana pergunta sobre a reunião de quinta",
  summary:
    "Ana quer saber se você confirma a reunião de quinta às 15h e se pode levar o relatório.",
  task: null,
  action_kind: null,
  due_date: null,
  wait_for: null,
  recipient: null,
  waiting_on_you: [{ text: "Confirmar a reunião de quinta", asked_on: "2026-12-08" }],
  key_dates: [{ date: "2026-12-11", label: "Reunião" }],
  timeline: [
    { from: "Ana Souza", date: "2026-12-08", gist: "Pergunta se a reunião está mantida." },
  ],
  why_flagged: ["Ana fez uma pergunta direta a você"],
  companies: [{ email: "ana@empresa.com.br", company: "Empresa" }],
};

/** `valid` without one field. */
function without(field: keyof ThreadAnalysis): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...valid };
  delete copy[field];
  return copy;
}

const parse = (change: Record<string, unknown>) =>
  threadAnalysisSchema.safeParse({ ...valid, ...change });
/** "path: message" for each problem, as the gateway's retry note lists them. */
const problems = (change: Record<string, unknown>) =>
  (parse(change).error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);

describe("threadAnalysisSchema (PRD req. 18)", () => {
  it("accepts a complete answer", () => {
    expect(parse({}).success).toBe(true);
  });

  it("accepts every category with its required fields", () => {
    const answers = {
      needs_reply: {},
      needs_action: {
        category: "needs_action",
        task: "preencher o formulário",
        action_kind: "form",
      },
      deadline: { category: "deadline", due_date: "2026-12-14" },
      good_to_know: { category: "good_to_know" },
      skipped: { category: "skipped", skip_reason: "newsletter" },
      awaiting_reply: {
        category: "awaiting_reply",
        wait_for: "aprovação da proposta",
        recipient: { name: "Tomás Ibarra", company: "Northwind" },
      },
    };
    expect(Object.keys(answers)).toEqual([...CATEGORIES]);
    for (const change of Object.values(answers)) expect(problems(change)).toEqual([]);
  });

  it.each([
    ["title", TITLE_MAX],
    ["summary", SUMMARY_MAX],
  ])("%s: at most %i characters", (field, max) => {
    expect(problems({ [field]: "a".repeat(max) })).toEqual([]);
    expect(problems({ [field]: "a".repeat(max + 1) })).toEqual([
      `${field}: Too big: expected string to have <=${max} characters`,
    ]);
  });

  it("counts accented characters as one", () => {
    expect(problems({ title: "ã".repeat(TITLE_MAX) })).toEqual([]);
  });

  it("task: at most 60 characters, and required for needs_action", () => {
    const action = { category: "needs_action", action_kind: "sign" };
    expect(problems({ ...action, task: "a".repeat(TASK_MAX) })).toEqual([]);
    expect(problems({ ...action, task: "a".repeat(TASK_MAX + 1) })).toHaveLength(1);
    expect(problems({ ...action, task: null })).toEqual([
      "task: Required when category is needs_action.",
    ]);
  });

  it("skip_reason is required for skipped threads", () => {
    expect(problems({ category: "skipped", skip_reason: null })).toEqual([
      "skip_reason: Required when category is skipped.",
    ]);
    expect(problems({ category: "skipped", skip_reason: "spam" })).toHaveLength(1);
  });

  it("a deadline needs a date", () => {
    expect(problems({ category: "deadline", key_dates: [] })).toEqual([
      "due_date: A deadline needs due_date (or at least one key_dates item).",
    ]);
    expect(problems({ category: "deadline" })).toEqual([]); // the key date is enough
  });

  it("why_flagged has 1 to 3 reasons", () => {
    expect(problems({ why_flagged: [] })).toHaveLength(1);
    expect(problems({ why_flagged: ["a", "b", "c"] })).toEqual([]);
    expect(problems({ why_flagged: ["a", "b", "c", "d"] })).toHaveLength(1);
  });

  it("dates are real calendar dates in YYYY-MM-DD", () => {
    expect(problems({ due_date: "2026-12-14" })).toEqual([]);
    for (const bad of ["14/12/2026", "2026-02-30", "2026-12-14T10:00:00Z", ""]) {
      expect(problems({ due_date: bad })).toHaveLength(1);
    }
    expect(problems({ key_dates: [{ date: "amanhã", label: "Prazo" }] })).toHaveLength(1);
    expect(problems({ waiting_on_you: [{ text: "Responder", asked_on: null }] })).toEqual([]);
  });

  it("rejects empty or whitespace-only text", () => {
    expect(problems({ title: "   " })).toHaveLength(1);
    expect(problems({ why_flagged: [""] })).toHaveLength(1);
  });

  it("rejects unknown fields, missing fields and bad values", () => {
    expect(problems({ confidence: 0.9 })).toHaveLength(1);
    expect(threadAnalysisSchema.safeParse(without("summary")).success).toBe(false);
    expect(problems({ category: "urgent" })).toHaveLength(1);
    expect(problems({ action_kind: "call" })).toHaveLength(1);
    expect(problems({ companies: [{ email: "not an email", company: "X" }] })).toHaveLength(1);
  });

  it("companies may be left out", () => {
    expect(threadAnalysisSchema.safeParse(without("companies")).success).toBe(true);
  });

  it("converts to the JSON Schema the providers get, with limits and every field required", () => {
    const json = z.toJSONSchema(threadAnalysisSchema) as {
      properties: Record<string, { maxLength?: number; description?: string }>;
      required: string[];
      additionalProperties: boolean;
    };
    expect(json.additionalProperties).toBe(false);
    expect(json.required.sort()).toEqual(
      Object.keys(valid)
        .filter((k) => k !== "companies")
        .sort(),
    );
    expect(json.properties.title.maxLength).toBe(TITLE_MAX);
    expect(json.properties.summary.maxLength).toBe(SUMMARY_MAX);
    expect(json.properties.category.description).toContain("needs_reply, needs_action, deadline");
  });
});

describe("events (PRD 0002 req. 41, classify-thread.v2)", () => {
  const event = {
    title: "Entrevista: etapa de system design",
    start: "2026-12-10T10:00",
    end: "2026-12-10T11:30",
    all_day: false,
    location: "Zoom (link no e-mail)",
    participants: ["Priya Natarajan"],
    status: "proposed",
    reason: "A Priya propôs o novo horário e perguntou se você ainda conduz a etapa.",
  };

  it("accepts up to 5 events, and answers without any (v1)", () => {
    expect(parse({ events: [event] }).success).toBe(true);
    expect(parse({ events: Array(EVENTS_MAX).fill(event) }).success).toBe(true);
    expect(parse({ events: Array(EVENTS_MAX + 1).fill(event) }).success).toBe(false);
    expect(threadAnalysisSchema.safeParse(valid).success).toBe(true);
  });

  it("checks lengths and statuses, and leaves odd dates to the normalizer", () => {
    expect(parse({ events: [{ ...event, title: "x".repeat(61) }] }).success).toBe(false);
    expect(parse({ events: [{ ...event, reason: "x".repeat(121) }] }).success).toBe(false);
    expect(parse({ events: [{ ...event, location: "x".repeat(81) }] }).success).toBe(false);
    expect(parse({ events: [{ ...event, status: "deadline" }] }).success).toBe(false);
    expect(parse({ events: [{ ...event, extra: 1 }] }).success).toBe(false);
    // An all-day date, a null end and an unplaceable start all pass validation.
    expect(
      parse({ events: [{ ...event, start: "2026-12-14", end: null, all_day: true }] }).success,
    ).toBe(true);
    expect(parse({ events: [{ ...event, start: "quinta de manhã" }] }).success).toBe(true);
  });

  it("is dropped for skipped threads (D48) and becomes [] when left out", () => {
    const skipped = threadAnalysisSchema.parse({
      ...valid,
      category: "skipped",
      skip_reason: "newsletter",
      events: [event],
    });
    expect(normalizeAnalysis(skipped).events).toEqual([]);
    expect(normalizeAnalysis(threadAnalysisSchema.parse(valid)).events).toEqual([]);
    const reply = threadAnalysisSchema.parse({ ...valid, events: [event] });
    expect(normalizeAnalysis(reply).events).toHaveLength(1);
  });
});

describe("normalizeAnalysis", () => {
  it("clears fields that don't belong to the category", () => {
    const result = normalizeAnalysis({
      ...valid,
      category: "good_to_know",
      skip_reason: "other",
      task: "algo",
      action_kind: "pay",
    });
    expect(result).toMatchObject({ skip_reason: null, task: null, action_kind: null });
  });

  it("keeps them where they belong", () => {
    expect(
      normalizeAnalysis({
        ...valid,
        category: "needs_action",
        task: "assinar",
        action_kind: "sign",
      }),
    ).toMatchObject({ task: "assinar", action_kind: "sign" });
    expect(
      normalizeAnalysis({ ...valid, category: "skipped", skip_reason: "receipt" }).skip_reason,
    ).toBe("receipt");
  });

  it("keeps a due date on any category (PRD req. 16)", () => {
    expect(normalizeAnalysis({ ...valid, due_date: "2026-12-20" }).due_date).toBe("2026-12-20");
  });

  it("gives a deadline without due_date its earliest key date", () => {
    const result = normalizeAnalysis({
      ...valid,
      category: "deadline",
      due_date: null,
      key_dates: [
        { date: "2026-12-20", label: "Pagamento" },
        { date: "2026-12-15", label: "Inscrição" },
      ],
    });
    expect(result.due_date).toBe("2026-12-15");
    expect(normalizeAnalysis({ ...valid, due_date: null }).due_date).toBeNull(); // not a deadline
  });

  it("drops repeated companies and fills a missing list", () => {
    const repeated = [
      { email: "ana@empresa.com.br", company: "Empresa" },
      { email: "ANA@empresa.com.br", company: "Empresa SA" },
    ];
    expect(normalizeAnalysis({ ...valid, companies: repeated }).companies).toEqual([repeated[0]]);
    expect(normalizeAnalysis(without("companies") as ThreadAnalysis).companies).toEqual([]);
  });
});

describe("database enum mapping", () => {
  it("covers every value both ways", () => {
    expect(Object.keys(categoryToDb)).toEqual([...CATEGORIES]);
    expect(Object.values(categoryToDb).sort()).toEqual(Object.values(NoteCategory).sort());
    expect(Object.keys(skipReasonToDb)).toEqual([...SKIP_REASONS]);
    expect(Object.values(skipReasonToDb).sort()).toEqual(Object.values(SkipReason).sort());
    expect(Object.keys(actionKindToDb)).toEqual([...ACTION_KINDS]);
    expect(Object.values(actionKindToDb).sort()).toEqual(Object.values(ActionKind).sort());
  });
});

describe("awaiting_reply (PRD 0005 req. 8, classify-thread.v3)", () => {
  const awaiting = {
    ...valid,
    category: "awaiting_reply" as const,
    wait_for: "aprovação da proposta",
    recipient: { name: "Tomás Ibarra", company: null },
  };

  it("needs wait_for", () => {
    expect(problems({ category: "awaiting_reply" })).toEqual([
      "wait_for: Required when category is awaiting_reply.",
    ]);
  });

  it("is refused when the user's message isn't the last one (the schema without it)", () => {
    expect(analysisSchema(true).safeParse(awaiting).success).toBe(true);
    const refused = analysisSchema(false).safeParse(awaiting);
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0].path).toEqual(["category"]);
    // The JSON Schema the provider gets doesn't offer it either.
    const json = z.toJSONSchema(analysisSchema(false)) as unknown as {
      properties: { category: { enum: string[] } };
    };
    expect(json.properties.category.enum).not.toContain("awaiting_reply");
    expect(analysisSchema(false).safeParse(valid).success).toBe(true);
  });

  it("keeps wait_for and the recipient only for awaiting_reply", () => {
    expect(normalizeAnalysis(awaiting)).toMatchObject({
      wait_for: "aprovação da proposta",
      recipient: { name: "Tomás Ibarra", company: null },
    });
    const stray = normalizeAnalysis({ ...valid, wait_for: "x", recipient: awaiting.recipient });
    expect(stray).toMatchObject({ wait_for: null, recipient: null });
  });

  it("cuts a long wait_for at a whole word, with an ellipsis (D110)", () => {
    const long = "retorno sobre a proposta comercial revisada e o novo cronograma de entregas";
    const cut = cutWaitFor(long);
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cut).toBe("retorno sobre a proposta comercial revisada e o novo…");
    expect(normalizeAnalysis({ ...awaiting, wait_for: long }).wait_for).toBe(cut);
    expect(cutWaitFor("  orçamento   e prazo ")).toBe("orçamento e prazo");
    expect(cutWaitFor("a".repeat(70))).toBe(`${"a".repeat(59)}…`);
    // The schema takes up to twice the limit, so a slightly long answer costs no retry.
    expect(problems({ ...awaiting, wait_for: long })).toEqual([]);
  });
});
