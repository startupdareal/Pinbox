import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isTestFile, root, sourceFiles } from "./source-files";

// PRD 0007 req. 3: the mascot never appears where the tone has to be serious: the admin
// area, the Gmail disconnect and account sections of Configurações, and error pages.
// (The root 404 is not one of them, even when it answers for /admin: D172.)

const SERIOUS_DIRS = ["src/app/admin", "src/components/admin", "src/app/(app)/configuracoes"];
const SERIOUS_FILES = ["src/components/settings/AccountSection.tsx"];
/** Next's error pages, wherever they are: errors with data stay mascot-free (§5). */
const ERROR_PAGE = /(^|[\\/])(global-)?error\.(tsx|jsx|ts|js)$/;

/** True when the code imports the Mascot component or points at its files. */
function usesMascot(code: string): boolean {
  return /from\s+["'][^"']*brand\/Mascot["']/.test(code) || /["'`]\/mascot\//.test(code);
}

function seriousFiles(): string[] {
  const listed = [
    ...SERIOUS_DIRS.flatMap((dir) => sourceFiles(path.join(root, dir))),
    ...SERIOUS_FILES.map((file) => path.join(root, file)),
  ];
  const errorPages = sourceFiles(path.join(root, "src")).filter((file) => ERROR_PAGE.test(file));
  return [...new Set([...listed, ...errorPages])].filter((file) => !isTestFile(file));
}

describe("mascot placement", () => {
  it("stays out of the admin area, the account settings and error pages", () => {
    const files = seriousFiles();
    expect(files.length).toBeGreaterThan(10);
    const offenders = files
      .filter((file) => usesMascot(readFileSync(file, "utf8")))
      .map((file) => path.relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("recognises an import of the component or a link to its files", () => {
    expect(usesMascot('import { Mascot } from "@/components/brand/Mascot";')).toBe(true);
    expect(usesMascot('import { Mascot } from "../brand/Mascot";')).toBe(true);
    expect(usesMascot('<img src="/mascot/mascote-404.svg" />')).toBe(true);
    expect(usesMascot('import { LogoMark } from "../icons"; const v = "/video/a.mp4";')).toBe(
      false,
    );
  });
});
