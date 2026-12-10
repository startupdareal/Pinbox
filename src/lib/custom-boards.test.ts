import { describe, expect, it } from "vitest";
import { cleanGoal, cleanName, goalError, goalErrors, nameError } from "./custom-boards";

describe("goal rules (PRD req. 42)", () => {
  it("cleans spaces and blank lines", () => {
    expect(cleanGoal("  Mudança   de\tapartamento \n\n\n\nem janeiro  ")).toBe(
      "Mudança de apartamento \n\nem janeiro",
    );
  });

  it.each([
    ["", goalErrors.tooShort],
    ["123456789", goalErrors.tooShort],
    ["   123456789     ", goalErrors.tooShort], // spaces don't count
    ["1234567890", null],
    ["x".repeat(500), null],
    ["x".repeat(501), goalErrors.tooLong],
  ])("%j → %s", (goal, expected) => expect(goalError(goal)).toBe(expected));
});

describe("name rules (D5)", () => {
  it.each([
    ["", "Dê um nome ao quadro."],
    ["   ", "Dê um nome ao quadro."],
    ["Mudança", null],
    ["x".repeat(40), null],
    ["x".repeat(41), "Use no máximo 40 caracteres."],
  ])("%j → %s", (name, expected) => expect(nameError(name)).toBe(expected));

  it("keeps the name on one line", () => {
    expect(cleanName("  Meu\n apê   novo ")).toBe("Meu apê novo");
  });
});
