import { describe, expect, it } from "vitest";
import { cardChars, charCount } from "./chars";

describe("charCount and cardChars (PRD 0002 req. 31)", () => {
  it("counts characters, not UTF-16 units", () => {
    expect(charCount("Reunião")).toBe(7);
    expect(charCount("Ok 😀")).toBe(4);
    expect(charCount("")).toBe(0);
    expect(charCount(null)).toBe(0);
  });

  it("adds title, summary and task", () => {
    expect(cardChars({ title: "Contrato", summary: "Assinar até sexta.", task: "Assinar" })).toBe(
      8 + 18 + 7,
    );
    expect(cardChars({ title: "Aviso", summary: "Nada a fazer.", task: null })).toBe(5 + 13);
  });
});
