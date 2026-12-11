// Which empty or error state the board shows (task 6.5; D2, D8, D18). Pure and
// browser-safe: the board page passes the server's data, this decides.

import type { LlmConnectionStatus, LlmErrorKind } from "@/generated/prisma/enums";
import type { SyncStatusData } from "./sync-status";

export type BoardNotice =
  /** The first 30-day import is still running. */
  | { kind: "importing" }
  /** No working AI saved yet (D2). */
  | { kind: "no-llm"; waiting: number }
  /** The connection is marked Erro (D8). Notes already made stay on the board. */
  | { kind: "llm-error"; error: LlmErrorKind | null; waiting: number }
  /** Connected, and threads are still being read. */
  | { kind: "analyzing"; waiting: number };

export type BoardState = {
  notice: BoardNotice | null;
  /** Nothing on the board and nothing to explain why: "Nada no seu quadro agora". */
  empty: boolean;
  /** The daily summary card, hidden while it could only mislead (no AI and none yet). */
  showSummary: boolean;
  /** Refresh the board every few seconds, so new notes appear (D18). */
  live: boolean;
};

export function boardState(input: {
  sync: Pick<SyncStatusData, "account" | "syncState" | "firstSyncDone">;
  llm: { status: LlmConnectionStatus; lastError: LlmErrorKind | null };
  waiting: number;
  notes: number;
  hasSummary: boolean;
}): BoardState {
  const { sync, llm, waiting, notes, hasSummary } = input;
  const gmailOk = sync.account === "ACTIVE";
  const importing = gmailOk && !sync.firstSyncDone;
  const syncing = gmailOk && (sync.syncState === "FIRST_SYNC" || sync.syncState === "SYNCING");
  const connected = llm.status === "CONNECTED";

  let notice: BoardNotice | null = null;
  if (importing) notice = { kind: "importing" };
  else if (llm.status === "ERROR") notice = { kind: "llm-error", error: llm.lastError, waiting };
  else if (!connected) notice = { kind: "no-llm", waiting };
  else if (waiting > 0) notice = { kind: "analyzing", waiting };

  return {
    notice,
    empty: notes === 0 && notice === null,
    showSummary: hasSummary || (connected && !importing),
    live: importing || syncing || (connected && waiting > 0),
  };
}
