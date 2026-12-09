import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

const c = {
  primary: "#E0FF00",
  secondary: "#FF6422",
  tertiary: "#FCF7F0",
  cta: "#8443D8",
  black: "#000000",
  white: "#FFFFFF",
  gray800: "#8C8C8C",
  gray400: "#F3F3F3",
  gray300: "#F9F9F9",
  error: "#FF2222",
};

describe("contrastRatio", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio(c.black, c.white)).toBeCloseTo(21, 5);
    expect(contrastRatio(c.white, c.white)).toBe(1);
    expect(contrastRatio(c.white, c.black)).toBe(contrastRatio(c.black, c.white));
  });

  it("rejects colors that aren't #RRGGBB", () => {
    expect(() => contrastRatio("#FFF", c.black)).toThrow();
  });
});

// The text and background pairs the screens use. Each must reach 4.5:1 (PRD §6).
const textPairs: [string, string, string][] = [
  ["black text on white", c.black, c.white],
  ["black text on lime (reply notes, tags, + button)", c.black, c.primary],
  ["black text on cream (deadline notes)", c.black, c.tertiary],
  ["black text on gray-400 (fields, FYI notes, filters)", c.black, c.gray400],
  ["black text on gray-300 (sidebar)", c.black, c.gray300],
  ["black text on orange (deadline tag)", c.black, c.secondary],
  ["white text on black (summary card, active filter)", c.white, c.black],
  ["lime text on black (summary card heading)", c.primary, c.black],
  ["white label on purple (CTA button)", c.white, c.cta],
  ["black text on red (Erro chip, D8)", c.black, c.error],
];

describe("design color pairs", () => {
  it.each(textPairs)("%s reaches 4.5:1", (_, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("confirms the pairs the design must avoid for small text", () => {
    expect(contrastRatio(c.gray800, c.white)).toBeLessThan(4.5);
    expect(contrastRatio(c.secondary, c.white)).toBeLessThan(4.5); // so links are underlined
    expect(contrastRatio(c.white, c.error)).toBeLessThan(4.5); // so the Erro chip uses black
  });

  // WCAG 2.2 non-text contrast: the focus ring needs 3:1 against what it sits on.
  it.each([
    ["white", c.white],
    ["lime", c.primary],
    ["cream", c.tertiary],
    ["gray-400", c.gray400],
    ["gray-300", c.gray300],
  ])("the black focus ring reaches 3:1 on %s", (_, bg) => {
    expect(contrastRatio(c.black, bg)).toBeGreaterThanOrEqual(3);
  });

  it("the white focus ring on dark surfaces reaches 3:1", () => {
    expect(contrastRatio(c.white, c.black)).toBeGreaterThanOrEqual(3);
  });
});
