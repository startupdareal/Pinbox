import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatusData } from "@/lib/sync-status";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/entrar/actions", () => ({ signInWithGoogle: vi.fn() }));

const { SyncStatus } = await import("./SyncStatus");

const NOW = new Date("2026-12-10T15:00:00Z");
const synced: SyncStatusData = {
  account: "ACTIVE",
  syncState: "IDLE",
  firstSyncDone: true,
  lastSyncedAt: "2026-12-10T14:58:00Z",
  lastSyncError: null,
  timeZone: "America/Sao_Paulo",
};

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockClear();
});
afterEach(() => vi.useRealTimers());

const status = () => screen.getByRole("status", { name: "Status da sincronização" });

describe("SyncStatus (task 4.7)", () => {
  it("shows when the last sync finished, without a button", async () => {
    const { container } = render(<SyncStatus initial={synced} now={() => NOW} />);
    expect(status()).toHaveTextContent("Sincronizado há 2 min");
    expect(screen.queryByRole("button")).toBeNull();
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });

  it("offers to reconnect when Google ended the access", async () => {
    const { container } = render(
      <SyncStatus initial={{ ...synced, account: "NEEDS_RECONNECT" }} now={() => NOW} />,
    );
    expect(status()).toHaveTextContent("Reconecte o Gmail");
    const button = screen.getByRole("button", { name: "Reconectar Gmail" });
    expect(button.closest("form")).not.toBeNull();
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });

  it("polls every 5 s while syncing and refreshes the page when it finishes (D18)", async () => {
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce({ ...synced, syncState: "SYNCING" })
      .mockResolvedValueOnce({ ...synced, lastSyncedAt: NOW.toISOString() });
    render(
      <SyncStatus
        initial={{ ...synced, syncState: "SYNCING" }}
        fetchStatus={fetchStatus}
        now={() => NOW}
      />,
    );
    expect(status()).toHaveTextContent("Sincronizando…");

    await act(() => vi.advanceTimersByTimeAsync(4_999));
    expect(fetchStatus).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(status()).toHaveTextContent("Sincronizado agora");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("checks once a minute when idle, and keeps going after a failed request", async () => {
    const fetchStatus = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(synced);
    let now = NOW;
    render(<SyncStatus initial={synced} fetchStatus={fetchStatus} now={() => now} />);
    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(fetchStatus).not.toHaveBeenCalled();
    now = new Date(NOW.getTime() + 60_000);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(status()).toHaveTextContent("Sincronizado há 3 min");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it("stops polling when nothing can change without the user", async () => {
    const fetchStatus = vi.fn();
    render(
      <SyncStatus
        initial={{ ...synced, account: "DISCONNECTED" }}
        fetchStatus={fetchStatus}
        now={() => NOW}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(fetchStatus).not.toHaveBeenCalled();
  });
});

describe("SyncStatus chip (the board header, 6.3)", () => {
  it("shows the same text in a gray chip", () => {
    render(<SyncStatus initial={synced} now={() => NOW} variant="chip" />);
    expect(status()).toHaveTextContent("Sincronizado há 2 min");
    expect(status()).toHaveClass("bg-gray-400");
  });

  it("offers to reconnect next to it when needed", () => {
    render(
      <SyncStatus
        initial={{ ...synced, account: "NEEDS_RECONNECT" }}
        now={() => NOW}
        variant="chip"
      />,
    );
    expect(status()).toHaveClass("bg-tertiary");
    expect(screen.getByRole("button", { name: "Reconectar Gmail" })).toBeInTheDocument();
  });

  it("refreshes the page when staff turn a feature on or off (PRD 0010 req. 22)", async () => {
    const on = { followUpNudge: true, boardSuggestions: true };
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce({ ...synced, features: on })
      .mockResolvedValueOnce({ ...synced, features: { ...on, followUpNudge: false } });
    render(
      <SyncStatus
        initial={{ ...synced, features: on }}
        fetchStatus={fetchStatus}
        now={() => NOW}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
