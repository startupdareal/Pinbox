import { describe, expect, it } from "vitest";
import { boardState } from "./board-state";

const synced = { account: "ACTIVE" as const, syncState: "IDLE" as const, firstSyncDone: true };
const connected = { status: "CONNECTED" as const, lastError: null };
const base = { sync: synced, llm: connected, waiting: 0, notes: 5, hasSummary: true };

describe("boardState (task 6.5)", () => {
  it("shows plain notes when everything works", () => {
    expect(boardState(base)).toEqual({
      notice: null,
      empty: false,
      showSummary: true,
      live: false,
    });
  });

  it("puts the first import before everything else, and refreshes", () => {
    const state = boardState({
      ...base,
      sync: { ...synced, firstSyncDone: false, syncState: "FIRST_SYNC" },
      llm: { status: "NOT_CONFIGURED", lastError: null },
      notes: 0,
      hasSummary: false,
    });
    expect(state).toEqual({
      notice: { kind: "importing" },
      empty: false,
      showSummary: false,
      live: true,
    });
  });

  it("asks for an AI when none is saved (D2), with the waiting count", () => {
    const state = boardState({
      ...base,
      llm: { status: "NOT_CONFIGURED", lastError: null },
      waiting: 7,
      notes: 0,
      hasSummary: false,
    });
    expect(state).toEqual({
      notice: { kind: "no-llm", waiting: 7 },
      empty: false,
      showSummary: false,
      live: false,
    });
  });

  it("reports an AI in Erro (D8) and stops refreshing for it", () => {
    const state = boardState({
      ...base,
      llm: { status: "ERROR", lastError: "RATE_LIMITED" },
      waiting: 2,
    });
    expect(state.notice).toEqual({ kind: "llm-error", error: "RATE_LIMITED", waiting: 2 });
    expect(state.live).toBe(false);
  });

  it("keeps an existing summary visible without an AI", () => {
    expect(boardState({ ...base, llm: { status: "ERROR", lastError: null } }).showSummary).toBe(
      true,
    );
  });

  it("says threads are being read, and refreshes", () => {
    expect(boardState({ ...base, waiting: 3 })).toMatchObject({
      notice: { kind: "analyzing", waiting: 3 },
      live: true,
    });
  });

  it("is empty with no notes and nothing to explain", () => {
    expect(boardState({ ...base, notes: 0 })).toMatchObject({ notice: null, empty: true });
  });

  it("refreshes during a regular sync", () => {
    expect(boardState({ ...base, sync: { ...synced, syncState: "SYNCING" } }).live).toBe(true);
  });

  it("doesn't wait on an import Google stopped (the chip asks to reconnect)", () => {
    const state = boardState({
      ...base,
      sync: { account: "NEEDS_RECONNECT", syncState: "ERROR", firstSyncDone: false },
      notes: 0,
    });
    expect(state.notice).toBeNull();
    expect(state.live).toBe(false);
  });
});
