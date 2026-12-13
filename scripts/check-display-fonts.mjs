// `pnpm check:fonts`, after `pnpm build` (PRD 0007 Goal 4, D173): the 404's six display
// fonts must not be preloaded or linked by any other page, and nothing may point the
// browser at Google Fonts. Reads the build in .next/; changes nothing.
//
// Their @font-face rules do ship with every page (the root not-found is part of every
// route), which downloads nothing: a browser fetches a font file only when text uses it.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const NEXT = path.resolve(import.meta.dirname, "../.next");
const DISPLAY_FAMILIES = [
  "Permanent Marker",
  "Instrument Serif",
  "Bricolage Grotesque",
  "Shrikhand",
  "Caveat",
  "Space Mono",
];
/** The 404's own prerendered files, which may name the fonts. */
const NOT_FOUND_PAGES = new Set(["_not-found", "_global-error"]);

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const problems = [];
const cssFiles = walk(path.join(NEXT, "static")).filter((file) => file.endsWith(".css"));
const pageFiles = walk(path.join(NEXT, "server", "app")).filter((file) =>
  /\.(html|meta)$/.test(file),
);
if (cssFiles.length === 0 || pageFiles.length === 0) {
  console.error("check:fonts: no build found in .next/. Run `pnpm build` first.");
  process.exit(1);
}

// The display fonts' files, from their @font-face rules in the built CSS.
const displayFiles = new Map();
for (const file of cssFiles) {
  for (const [face] of readFileSync(file, "utf8").matchAll(/@font-face\s*\{[^}]*\}/g)) {
    const family = /font-family:\s*["']?([^;"'}]+)/.exec(face)?.[1].trim();
    if (!DISPLAY_FAMILIES.includes(family)) continue;
    for (const [, url] of face.matchAll(/url\(\s*["']?([^"')]+)/g)) {
      displayFiles.set(path.basename(url), family);
    }
  }
}
const found = new Set(displayFiles.values());
for (const family of DISPLAY_FAMILIES) {
  if (!found.has(family)) problems.push(`${family}: no @font-face in the built CSS`);
}

// Nothing in the build points at Google: next/font self-hosts every file.
for (const file of [...cssFiles, ...pageFiles]) {
  if (/fonts\.(googleapis|gstatic)\.com/.test(readFileSync(file, "utf8"))) {
    problems.push(`${path.relative(NEXT, file)}: points at Google Fonts`);
  }
}

// No other page preloads or links one of the display files.
let checkedPages = 0;
for (const file of pageFiles) {
  const page = path
    .relative(path.join(NEXT, "server", "app"), file)
    .split(path.sep)
    .join("/")
    .replace(/\.(html|meta)$/, "");
  if (NOT_FOUND_PAGES.has(page)) continue;
  checkedPages += file.endsWith(".html") ? 1 : 0;
  const text = readFileSync(file, "utf8");
  for (const [name, family] of displayFiles) {
    if (text.includes(name)) problems.push(`/${page}: references ${family} (${name})`);
  }
}

if (problems.length > 0) {
  console.error(`check:fonts failed:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(
  `check:fonts: ${displayFiles.size} display font files, none preloaded or linked by the ` +
    `${checkedPages} other prerendered pages; nothing points at Google Fonts.`,
);
