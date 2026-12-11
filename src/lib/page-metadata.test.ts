import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 10.6: pages had no <title> because their metadata read a copy object from a
// "use client" module, which a server file only gets as a client reference.
// Guard: no page or layout may use, in its metadata, a name imported from one.

const appDir = join(__dirname, "..", "app");
const srcDir = join(__dirname, "..");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return /^(page|layout)\.tsx$/.test(name) ? [path] : [];
  });
}

function resolve(spec: string): string | null {
  if (!spec.startsWith("@/")) return null;
  const base = join(srcDir, spec.slice(2));
  const candidates = [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")];
  return candidates.find((c) => existsSync(c)) ?? null;
}

function clientImports(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const file = resolve(m[2]);
    if (!file || !/^\s*["']use client["']/.test(readFileSync(file, "utf8"))) continue;
    for (const part of m[1].split(",")) {
      const local = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)
        .pop();
      if (local) names.push(local);
    }
  }
  return names;
}

/** The `metadata` export or `generateMetadata` function, up to the next top-level statement. */
function metadataBlock(source: string): string {
  const start = source.search(/export (const metadata|(async )?function generateMetadata)/);
  if (start < 0) return "";
  const rest = source.slice(start);
  const end = rest.slice(1).search(/\n(?=[a-zA-Z/])/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

describe("route metadata", () => {
  const files = routeFiles(appDir).filter((f) => metadataBlock(readFileSync(f, "utf8")));

  it("finds the routes that set metadata", () => {
    expect(files.length).toBeGreaterThanOrEqual(9);
  });

  it.each(files.map((f) => [f.slice(appDir.length + 1)]))(
    "%s reads no value from a client module",
    (rel) => {
      const source = readFileSync(join(appDir, rel), "utf8");
      const block = metadataBlock(source);
      const used = clientImports(source).filter((n) => new RegExp(`\\b${n}\\b`).test(block));
      expect(used).toEqual([]);
    },
  );

  it("catches a title read from a client module", () => {
    // The shape of the original bug, resolved against a real client module.
    const source = [
      'import { boardCopy } from "@/components/board/BoardScreen";',
      "export const metadata = { title: boardCopy.title };",
      "export default function Page() {}",
    ].join("\n");
    const used = clientImports(source).filter((n) => metadataBlock(source).includes(n));
    expect(used).toEqual(["boardCopy"]);
  });
});
