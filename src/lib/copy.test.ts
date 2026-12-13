import { describe, expect, it } from "vitest";
import {
  ActionKind,
  AiLanguage,
  LlmErrorKind,
  LlmProvider,
  NoteCategory,
  SkipReason,
  SyncFrequency,
} from "@/generated/prisma/enums";
import {
  actionKindLabel,
  aiLanguageLabel,
  boardFilters,
  categoryLabel,
  contactStatusLabel,
  filterLabel,
  llmErrorMessage,
  llmProviderLabel,
  noteTag,
  plural,
  showingNotes,
  skippedHeading,
  skipReasonLabel,
  skipReasonPlural,
  syncFrequencyLabel,
  threadSize,
} from "./copy";

// The types already demand a label per enum value; this also catches empty strings.
describe.each([
  ["NoteCategory", NoteCategory, categoryLabel],
  ["ActionKind", ActionKind, actionKindLabel],
  ["SkipReason (plural)", SkipReason, skipReasonPlural],
  ["SkipReason", SkipReason, skipReasonLabel],
  ["LlmProvider", LlmProvider, llmProviderLabel],
  ["LlmErrorKind", LlmErrorKind, llmErrorMessage],
  ["SyncFrequency", SyncFrequency, syncFrequencyLabel],
  ["AiLanguage", AiLanguage, aiLanguageLabel],
])("%s labels", (_, values, labels) => {
  it("has non-empty text for every value", () => {
    for (const value of Object.values(values)) {
      expect((labels as Record<string, string>)[value]?.trim()).toBeTruthy();
    }
  });
});

describe("noteTag", () => {
  const due = new Date("2026-12-14T00:00:00Z");

  it("shows the due date on deadline notes", () => {
    expect(noteTag({ category: "DEADLINE", dueDate: due })).toBe("Prazo 14/12");
  });

  it("falls back to 'Prazo' with no date", () => {
    expect(noteTag({ category: "DEADLINE", dueDate: null })).toBe("Prazo");
  });

  it("shows the action subtype on Needs action notes (D9)", () => {
    expect(noteTag({ category: "NEEDS_ACTION", actionKind: "FORM" })).toBe("Formulário");
    expect(noteTag({ category: "NEEDS_ACTION", actionKind: "DOWNLOAD" })).toBe("Download");
    expect(noteTag({ category: "NEEDS_ACTION", actionKind: "OTHER" })).toBe("Precisa de ação");
    expect(noteTag({ category: "NEEDS_ACTION" })).toBe("Precisa de ação");
  });

  it("shows the category otherwise, even when a due date exists (PRD req. 16)", () => {
    expect(noteTag({ category: "NEEDS_REPLY", dueDate: due })).toBe("Precisa responder");
    expect(noteTag({ category: "GOOD_TO_KNOW" })).toBe("Para saber");
  });
});

describe("counts", () => {
  it("pluralizes, with zero in the plural", () => {
    expect(plural(1, "nota", "notas")).toBe("1 nota");
    expect(plural(0, "nota", "notas")).toBe("0 notas");
    expect(plural(8, "nota", "notas")).toBe("8 notas");
  });

  it("matches the design's thread sizes", () => {
    expect(threadSize(1)).toBe("1 e-mail");
    expect(threadSize(5)).toBe("5 e-mails na conversa");
  });

  it("writes the board's counters", () => {
    expect(showingNotes(3, 8)).toBe("Mostrando 3 de 8 notas");
    expect(filterLabel("Todas", 8)).toBe("Todas · 8");
    expect(skippedHeading(134)).toBe("134 e-mails ficaram fora do quadro");
    expect(skippedHeading(1)).toBe("1 e-mail ficou fora do quadro");
  });

  it("lists the board filters in the design's order, All first", () => {
    expect(boardFilters.map((f) => f.label)).toEqual([
      "Todas",
      "Precisa responder",
      "Precisa de ação",
      "Prazos",
      "Para saber",
      "Aguardando",
      "Resolvidos",
    ]);
  });
});

describe("contactStatusLabel", () => {
  it.each([
    [{ kind: "WAITING_ON_YOU" } as const, "Esperando por você"],
    [{ kind: "NEEDS_ACTION" } as const, "Precisa de ação"],
    [{ kind: "DEADLINE", dueDate: new Date("2026-12-31T00:00:00Z") } as const, "Prazo 31/12"],
    [{ kind: "UP_TO_DATE" } as const, "Em dia"],
    [{ kind: "OUT_OF_TOUCH" } as const, "Sem contato"],
  ])("%o → %s", (status, expected) => {
    expect(contactStatusLabel(status)).toBe(expected);
  });
});
