import { describe, expect, it } from "vitest";
import { BUSY_POLL_MS, IDLE_POLL_MS, syncView, type SyncStatusData } from "./sync-status";

const NOW = new Date("2026-12-10T15:00:00Z");
const base: SyncStatusData = {
  account: "ACTIVE",
  syncState: "IDLE",
  firstSyncDone: true,
  lastSyncedAt: "2026-12-10T14:58:00Z",
  lastSyncError: null,
  timeZone: "America/Sao_Paulo",
};
const view = (change: Partial<SyncStatusData>) => syncView({ ...base, ...change }, NOW);

describe("syncView (task 4.7)", () => {
  it("synced: says how long ago, checks again in a minute", () => {
    expect(view({})).toEqual({
      text: "Sincronizado há 2 min",
      tone: "ok",
      reconnect: false,
      pollMs: IDLE_POLL_MS,
    });
    expect(view({ lastSyncedAt: "2026-12-10T14:59:40Z" }).text).toBe("Sincronizado agora");
    expect(view({ lastSyncedAt: "2026-12-09T21:05:00Z" }).text).toBe("Sincronizado ontem às 18:05");
  });

  it.each([
    ["FIRST_SYNC", false, "Importando os últimos 30 dias…"],
    ["SYNCING", true, "Sincronizando…"],
    ["IDLE", false, "Preparando a primeira sincronização…"],
  ] as const)("%s (first sync done: %s) is busy and polls every 5 s", (syncState, done, text) => {
    expect(view({ syncState, firstSyncDone: done, lastSyncedAt: null })).toEqual({
      text,
      tone: "busy",
      reconnect: false,
      pollMs: BUSY_POLL_MS,
    });
  });

  it("needs reconnect: asks for it and stops polling", () => {
    const expected = {
      text: "O Google encerrou o acesso. Reconecte o Gmail para continuar.",
      tone: "warning",
      reconnect: true,
      pollMs: null,
    };
    expect(view({ account: "NEEDS_RECONNECT" })).toEqual(expected);
    expect(view({ syncState: "ERROR", lastSyncError: "needs_reconnect" })).toEqual(expected);
  });

  it("a failure a retry can't fix also offers to reconnect", () => {
    expect(
      view({ syncState: "ERROR", lastSyncError: "gmail_forbidden:accessNotConfigured" }),
    ).toMatchObject({ reconnect: true, tone: "warning" });
  });

  it("a failure that will be retried keeps the last sync time", () => {
    expect(view({ syncState: "ERROR", lastSyncError: "gmail_unavailable" })).toEqual({
      text: "Sincronizado há 2 min. A última tentativa falhou; tentando de novo.",
      tone: "warning",
      reconnect: false,
      pollMs: IDLE_POLL_MS,
    });
    expect(
      view({ syncState: "ERROR", lastSyncError: "gmail_rate_limited", lastSyncedAt: null }).text,
    ).toBe("A sincronização falhou. Tentando de novo…");
  });

  it("disconnected: says so and stops polling", () => {
    expect(view({ account: "DISCONNECTED" })).toMatchObject({
      text: "Gmail desconectado.",
      reconnect: false,
      pollMs: null,
    });
  });
});
