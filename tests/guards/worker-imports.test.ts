import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { root } from "./source-files";

// The worker runs on plain Node (tsx), outside Next.js, where `import "server-only"` throws
// at startup. Vitest stubs that package, so only a check of the import graph catches a
// server-only module that the worker reaches.

const SPECIFIER =
  /(?:import|export)\s[^"']*?from\s*["']([^"']+)["']|import\s*\(?\s*["']([^"']+)["']/g;

/** A local import's file, or null for a package. Type-only imports never run, so skip them. */
function resolveLocal(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(root, "src", specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(from), specifier);
  else return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  return candidates.find((file) => existsSync(file) && /\.tsx?$/.test(file)) ?? null;
}

/** Every local file the entry loads at runtime, and each one's runtime imports. */
function runtimeGraph(entry: string): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (graph.has(file)) continue;
    // Comments out, so a comment that mentions an import doesn't count as one.
    const source = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const specifiers: string[] = [];
    for (const match of source.matchAll(SPECIFIER)) {
      if (/^(?:import|export)\s+type\s/.test(match[0])) continue;
      specifiers.push(match[1] ?? match[2]);
    }
    graph.set(file, specifiers);
    for (const specifier of specifiers) {
      const local = resolveLocal(file, specifier);
      if (local) queue.push(local);
    }
  }
  return graph;
}

describe("the worker's imports", () => {
  const graph = runtimeGraph(path.join(root, "worker", "index.ts"));

  it("reaches the job handlers", () => {
    expect(graph.has(path.join(root, "src", "server", "jobs", "handlers.ts"))).toBe(true);
  });

  it('never load a module that imports "server-only"', () => {
    const offenders = [...graph]
      .filter(([, specifiers]) => specifiers.includes("server-only"))
      .map(([file]) => path.relative(root, file).replaceAll("\\", "/"));
    expect(offenders).toEqual([]);
  });
});
