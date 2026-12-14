import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ getEnv: () => ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" }) }));

const { getDb } = await import("./db");
const store = globalThis as unknown as { pinboxPrisma?: unknown; pinboxPrismaClass?: unknown };

afterEach(() => {
  delete store.pinboxPrisma;
  delete store.pinboxPrismaClass;
});

describe("getDb", () => {
  it("keeps one client per process", () => {
    const first = getDb();
    // Compared by identity: a failing toBe would try to print the client.
    expect(getDb() === first).toBe(true);
  });

  it("replaces a client kept from before `prisma generate`, and closes it", () => {
    const stale = { $disconnect: vi.fn(async () => {}) };
    store.pinboxPrisma = stale;
    store.pinboxPrismaClass = class OldPrismaClient {};
    const db = getDb();
    expect(db === (stale as unknown)).toBe(false);
    expect(stale.$disconnect).toHaveBeenCalledOnce();
    expect(db.boardSuggestion).toBeDefined();
  });
});
