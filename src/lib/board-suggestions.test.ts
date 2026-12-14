import { describe, expect, it } from "vitest";
import {
  checkSuggestions,
  cleanAbout,
  normalizeBoardName,
  suggestionReason,
  suggestionsSchema,
  type RawSuggestion,
} from "./board-suggestions";

const ids = new Set(["n1", "n2", "n3", "n4", "n5", "n6"]);

const item = (overrides: Partial<RawSuggestion> = {}): RawSuggestion => ({
  name: "Renovação Northwind",
  goal: "Acompanhar a renovação do contrato da Northwind",
  about: "Proposta para o Tomás e pedido do 1º tri",
  noteIds: ["n1", "n2"],
  ...overrides,
});

describe("normalizeBoardName (req. 15, D206)", () => {
  it("ignores accents, case and extra spaces", () => {
    expect(normalizeBoardName("  Renovação   NORTHWIND ")).toBe("renovacao northwind");
    expect(normalizeBoardName("Mudança")).toBe(normalizeBoardName("mudanca"));
    expect(normalizeBoardName("Ação e reação")).toBe("acao e reacao");
  });
});

describe("suggestionReason (req. 15)", () => {
  it("adds the post-it count, singular for one", () => {
    expect(suggestionReason("Faturas da Acme e reembolso de R$ 620", 2)).toBe(
      "Faturas da Acme e reembolso de R$ 620: 2 post-its",
    );
    expect(suggestionReason("Passagens", 1)).toBe("Passagens: 1 post-it");
  });
});

describe("cleanAbout (D207)", () => {
  it("drops the final period and collapses spaces", () => {
    expect(cleanAbout(" Orçamento,  NDA e prazos. ")).toBe("Orçamento, NDA e prazos");
    expect(cleanAbout("Fim...")).toBe("Fim");
  });
});

describe("suggestionsSchema (req. 14)", () => {
  it("accepts an empty list and rejects extra fields", () => {
    expect(suggestionsSchema.safeParse({ suggestions: [] }).success).toBe(true);
    expect(suggestionsSchema.safeParse({ suggestions: [{ ...item(), extra: 1 }] }).success).toBe(
      false,
    );
  });
});

describe("checkSuggestions (req. 15)", () => {
  const check = (raw: RawSuggestion[], blockedNames: string[] = []) =>
    checkSuggestions(raw, { inputIds: ids, blockedNames });

  it("keeps a good suggestion, cleaned and numbered", () => {
    expect(check([item({ name: " Renovação  Northwind ", about: "Proposta." })])).toEqual([
      {
        position: 1,
        name: "Renovação Northwind",
        goal: "Acompanhar a renovação do contrato da Northwind",
        about: "Proposta",
        noteIds: ["n1", "n2"],
      },
    ]);
  });

  it("drops bad names, goals and reasons", () => {
    expect(
      check([
        item({ name: "" }),
        item({ name: "Um nome com cinco palavras" }),
        item({ name: "x".repeat(41) }),
        item({ goal: "curto" }),
        item({ goal: "x".repeat(501) }),
        item({ about: "" }),
        item({ about: "." }),
        item({ about: "x".repeat(91) }),
      ]),
    ).toEqual([]);
  });

  it("needs two notes from the input, counted once", () => {
    expect(check([item({ noteIds: ["n1", "n1"] })])).toEqual([]);
    expect(check([item({ noteIds: ["n1", "n99"] })])).toEqual([]);
    expect(check([item({ noteIds: ["n1", "n99", "n2", "n2"] })])[0]?.noteIds).toEqual(["n1", "n2"]);
  });

  it("drops names of existing boards and dismissed suggestions, accents and case aside", () => {
    expect(check([item({ name: "Renovacao northwind" })], ["Renovação Northwind"])).toEqual([]);
    expect(check([item()], ["  RENOVAÇÃO   NORTHWIND"])).toEqual([]);
  });

  it("keeps the first of two items with the same name", () => {
    const result = check([
      item({ noteIds: ["n1", "n2"] }),
      item({ name: "renovação northwind", noteIds: ["n3", "n4", "n5"] }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].noteIds).toEqual(["n1", "n2"]);
  });

  it("sorts by note count, keeps ties in the AI's order, and keeps three", () => {
    const result = check([
      item({ name: "A", noteIds: ["n1", "n2"] }),
      item({ name: "B", noteIds: ["n1", "n2", "n3", "n4"] }),
      item({ name: "C", noteIds: ["n3", "n4"] }),
      item({ name: "D", noteIds: ["n4", "n5", "n6"] }),
    ]);
    expect(result.map((s) => [s.position, s.name])).toEqual([
      [1, "B"],
      [2, "D"],
      [3, "A"],
    ]);
  });
});
