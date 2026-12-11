import { readdirSync } from "node:fs";
import path from "node:path";

// Shared by the guard tests that scan the app's own source (Gmail read-only, no Calendar).

export const root = path.resolve(import.meta.dirname, "../..");
/** Where the app's code lives: the web app and the worker. */
export const scannedDirs = ["src", "worker"];
/** Generated code (the Prisma client) isn't ours to scan. */
const skipped = new Set([path.join(root, "src", "generated")]);

/** Every TypeScript and JavaScript file under `dir`, generated code left out. */
export function sourceFiles(dir: string): string[] {
  if (skipped.has(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

/** The whole app's source files. */
export function appSourceFiles(): string[] {
  return scannedDirs.flatMap((dir) => sourceFiles(path.join(root, dir)));
}

export function isTestFile(file: string): boolean {
  return /\.test\.tsx?$/.test(file);
}
