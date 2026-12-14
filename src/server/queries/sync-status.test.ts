import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadSyncStatus, STALE_RUNNING_MS } from "./sync-status";

const NOW = new Date("2026-12-10T15:00:00Z");

function fakeDb(account: Record<string, unknown> | null, timeZone: string | null = null) {
  const accountFind = vi.fn().mockResolvedValue(account);
  const db = {
    googleAccount: { findUnique: accountFind },
    settings: { findUnique: vi.fn().mockResolvedValue(timeZone ? { timeZone } : null) },
    userFeature: { findMany: vi.fn().mockResolvedValue([{ feature: "BOARD_SUGGESTIONS" }]) },
  } as unknown as Pick<PrismaClient, "googleAccount" | "settings" | "userFeature">;
  return { db, accountFind };
}

const account = (change: Record<string, unknown> = {}) => ({
  status: "ACTIVE",
  syncState: "IDLE",
  firstSyncCompletedAt: new Date("2026-12-01T00:00:00Z"),
  lastSyncedAt: new Date("2026-12-10T14:58:00Z"),
  lastSyncError: null,
  updatedAt: new Date("2026-12-10T14:58:00Z"),
  ...change,
});

describe("loadSyncStatus", () => {
  it("returns the account's state and the user's time zone", async () => {
    const { db } = fakeDb(account(), "Europe/Lisbon");
    expect(await loadSyncStatus(db, "u1", NOW)).toEqual({
      account: "ACTIVE",
      syncState: "IDLE",
      firstSyncDone: true,
      lastSyncedAt: "2026-12-10T14:58:00.000Z",
      lastSyncError: null,
      timeZone: "Europe/Lisbon",
      features: { followUpNudge: true, boardSuggestions: false },
    });
  });

  it("never selects tokens", async () => {
    const { db, accountFind } = fakeDb(account());
    await loadSyncStatus(db, "u1", NOW);
    const select = accountFind.mock.calls[0][0].select;
    expect(Object.keys(select).filter((k) => /token|scope|sub/i.test(k))).toEqual([]);
    expect(accountFind.mock.calls[0][0].where).toEqual({ userId: "u1" });
  });

  it("shows a running sync as running", async () => {
    const startedRecently = new Date(NOW.getTime() - 60_000);
    const { db } = fakeDb(account({ syncState: "SYNCING", updatedAt: startedRecently }));
    expect((await loadSyncStatus(db, "u1", NOW)).syncState).toBe("SYNCING");
  });

  it("doesn't show 'Sincronizando…' forever for a job that died", async () => {
    const longAgo = new Date(NOW.getTime() - STALE_RUNNING_MS - 1);
    const { db } = fakeDb(account({ syncState: "FIRST_SYNC", updatedAt: longAgo }));
    expect((await loadSyncStatus(db, "u1", NOW)).syncState).toBe("IDLE");
  });

  it("handles a user without a Google account", async () => {
    const { db } = fakeDb(null);
    expect(await loadSyncStatus(db, "u1", NOW)).toMatchObject({
      account: "NONE",
      timeZone: "America/Sao_Paulo",
    });
  });
});
