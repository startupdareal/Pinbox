import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appSourceFiles, isTestFile, root } from "./source-files";

// PRD 0007 req. 10 and Goal 4: the 404's display fonts load on the 404 only. They are
// declared in one module, and only the root not-found page imports it (D173).

const FONT_MODULE = "src/app/not-found-fonts.ts";
const ONLY_IMPORTER = "src/app/not-found.tsx";
const DISPLAY_FONTS = [
  "Permanent_Marker",
  "Instrument_Serif",
  "Bricolage_Grotesque",
  "Shrikhand",
  "Caveat",
  "Space_Mono",
];

const files = appSourceFiles().filter((file) => !isTestFile(file));
const rel = (file: string) => path.relative(root, file).split(path.sep).join("/");

describe("display fonts", () => {
  it(`are declared in ${FONT_MODULE} only`, () => {
    const names = new RegExp(`\\b(${DISPLAY_FONTS.join("|")})\\b`);
    const declaring = files.filter((file) => names.test(readFileSync(file, "utf8"))).map(rel);
    expect(declaring).toEqual([FONT_MODULE]);
  });

  it(`are imported by ${ONLY_IMPORTER} only`, () => {
    const importing = files
      .filter((file) => /from\s+["'][^"']*not-found-fonts["']/.test(readFileSync(file, "utf8")))
      .map(rel);
    expect(importing).toEqual([ONLY_IMPORTER]);
  });
});
