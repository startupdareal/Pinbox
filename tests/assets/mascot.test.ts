import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The mascot's SVGs (PRD 0007 req. 1). They are generated: this test only reads them, so a
// missing, resized or no-longer-self-contained file fails CI instead of breaking a page.

const DIR = path.resolve(__dirname, "../../public/mascot");

const FILES = [
  {
    file: "mascote-principal.svg",
    width: 400,
    height: 520,
    title: "Mascote do Pinbox coberto de post-its, com gravata laranja e maleta preta",
  },
  {
    file: "mascote-soterrado.svg",
    width: 400,
    height: 520,
    title: "Mascote do Pinbox soterrado de post-its, com os olhos girando",
  },
  {
    file: "mascote-404.svg",
    width: 400,
    height: 520,
    title: "Mascote do Pinbox soterrado de post-its, procurando a página",
  },
  {
    file: "mascote-sob-controle.svg",
    width: 400,
    height: 520,
    title: "Mascote do Pinbox calmo, segurando um post-it resolvido",
  },
  {
    file: "mascote-comemorando.svg",
    width: 400,
    height: 520,
    title: "Mascote do Pinbox comemorando com os braços para cima",
  },
  { file: "mascote-avatar.svg", width: 284, height: 284, title: "Mascote do Pinbox" },
];

/** What makes an SVG depend on something outside itself, or carry text that needs a font. */
function outsideReferences(svg: string): string[] {
  const found: string[] = [];
  const patterns: [RegExp, string][] = [
    [/<script\b/i, "<script>"],
    [/<text\b/i, "<text>"],
    [/<foreignObject\b/i, "<foreignObject>"],
    [/font-family/i, "font-family"],
    [/@import/i, "@import"],
    [/\b(?:xlink:)?href\s*=\s*["'](?!#)/i, "an external href"],
    [/url\(\s*["']?(?!#)/i, "an external url()"],
  ];
  for (const [pattern, name] of patterns) if (pattern.test(svg)) found.push(name);
  return found;
}

describe("public/mascot", () => {
  it.each(FILES)("$file is $width×$height, titled, and self-contained", (asset) => {
    const svg = readFileSync(path.join(DIR, asset.file), "utf8");
    const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
    expect(root).toContain(`width="${asset.width}"`);
    expect(root).toContain(`height="${asset.height}"`);
    expect(/<title>([^<]*)<\/title>/.exec(svg)?.[1]).toBe(asset.title);
    expect(outsideReferences(svg)).toEqual([]);
  });

  it("catches what would make a file depend on something else", () => {
    expect(outsideReferences('<svg><use href="#a"/><path fill="url(#g)"/></svg>')).toEqual([]);
    expect(
      outsideReferences(
        '<svg><script/><text font-family="x">?</text><image href="https://x/y.png"/>' +
          '<style>@import "a.css"; p{fill:url(other.svg#g)}</style></svg>',
      ),
    ).toEqual([
      "<script>",
      "<text>",
      "font-family",
      "@import",
      "an external href",
      "an external url()",
    ]);
  });
});
