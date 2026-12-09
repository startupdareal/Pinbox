import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Keeps src/app/globals.css in step with design/tokens.json, the design system's export.

const root = path.resolve(import.meta.dirname, "../..");
const tokens = JSON.parse(readFileSync(path.join(root, "design/tokens.json"), "utf8")) as {
  color: { tokens: { name: string; value: string }[] };
  type: {
    groups: {
      styles: { name: string; fontSize: string; lineHeight: number; fontWeight: number }[];
    }[];
  };
  radius: { tokens: { name: string; value: string }[] };
  shadow: { tokens: { name: string; value: string }[] };
};
const css = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const theme = /@theme \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";

/** The value of a custom property declared in @theme, or undefined. */
function themeVar(name: string): string | undefined {
  const escaped = name.replace(/[-]/g, "\\-");
  return new RegExp(`^\\s*${escaped}:\\s*([^;]+);`, "m").exec(theme)?.[1].trim();
}

// Token names that differ between the library and our CSS.
const colorNames: Record<string, string> = { "modal-overlay": "overlay" };
const typeNames: Record<string, string | null> = {
  "content-heading-l": "content-l",
  "content-heading-m": "content-m",
  "content-heading-s": "content-s",
  // Duplicates in the library: body-xs = body-s, body-list-m = body-m. One class is enough.
  "body-xs": null,
  "body-xs-medium": null,
  "body-list-m": null,
  // Links use body text with the base `a` style in globals.css.
  link: null,
};
const shadowNames: Record<string, string> = {
  "card-base": "card",
  "card-hover": "card-hover",
  "menu-base": "menu",
  "dialog-base": "dialog",
};

describe("design tokens in globals.css", () => {
  it("parsed the @theme block (sanity check)", () => {
    expect(themeVar("--color-primary")).toBeDefined();
  });

  it.each(tokens.color.tokens)("color $name matches", ({ name, value }) => {
    const css = themeVar(`--color-${colorNames[name] ?? name}`);
    if (value === "{secondary}") {
      expect(css).toBe("var(--color-secondary)");
    } else {
      expect(css?.toLowerCase()).toBe(value.toLowerCase());
    }
  });

  // Medium and Bold body variants are font-medium / font-bold on the base class.
  const baseStyles = tokens.type.groups
    .flatMap((group) => group.styles)
    .filter((style) => !/-(medium|bold)$/.test(style.name) && typeNames[style.name] !== null);

  it.each(baseStyles)("type style $name matches", ({ name, fontSize, lineHeight, fontWeight }) => {
    const cssName = typeNames[name] ?? name;
    expect(themeVar(`--text-${cssName}`)).toBe(fontSize);
    expect(Number(themeVar(`--text-${cssName}--line-height`))).toBe(lineHeight);
    const weight = themeVar(`--text-${cssName}--font-weight`);
    // Body styles leave weight to font-medium / font-bold; regular is the default 400.
    expect(weight === undefined ? 400 : Number(weight)).toBe(fontWeight);
  });

  it.each(tokens.radius.tokens.filter((t) => t.name !== "radius-pill"))(
    "radius $name matches",
    ({ name, value }) => {
      expect(themeVar(`--radius-${name.replace("radius-", "")}`)).toBe(value);
    },
  );

  it.each(tokens.shadow.tokens)("shadow $name matches", ({ name, value }) => {
    expect(themeVar(`--shadow-${shadowNames[name]}`)).toBe(value);
  });

  it("uses the PRD's note colors", () => {
    expect(themeVar("--color-note-reply")).toBe("var(--color-primary)"); // #E0FF00
    expect(themeVar("--color-note-action")).toBe("var(--color-white)"); // #FFFFFF
    expect(themeVar("--color-note-deadline")).toBe("var(--color-tertiary)"); // #FCF7F0
    expect(themeVar("--color-note-fyi")).toBe("var(--color-gray-400)"); // #F3F3F3
  });
});
