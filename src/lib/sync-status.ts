// The sync status line (task 4.7): "Sincronizado há 2 min", "Sincronizando…", or what the
// user must do ("Reconecte o Gmail…"). Pure, and safe in the browser: the server sends
// SyncStatusData and the client turns it into text, so "há N min" stays current between
// polls.

import type { GoogleAccountStatus, SyncState } from "@/generated/prisma/enums";
import type { Features } from "./features";
import { formatAgoInline } from "./format";

export type SyncStatusData = {
  /** NONE: no Google account saved (shouldn't happen for a signed-in Google user). */
  account: GoogleAccountStatus | "NONE";
  /** A running state whose job died (worker stopped) is reported as IDLE or ERROR. */
  syncState: SyncState;
  firstSyncDone: boolean;
  /** ISO time of the last finished sync. */
  lastSyncedAt: string | null;
  /** Short machine code from the last failed sync (gmail_unavailable…), never content. */
  lastSyncError: string | null;
  timeZone: string;
  /**
   * The user's features (PRD 0010 req. 22): an open page refreshes when one changes.
   * Always set by the server; absent in the demo and older fixtures.
   */
  features?: Features;
};

export type SyncTone = "ok" | "busy" | "warning";

export type SyncView = {
  text: string;
  tone: SyncTone;
  /** Show the "Reconectar Gmail" button. */
  reconnect: boolean;
  /** How often to ask the server again, or null to stop. */
  pollMs: number | null;
};

/** D18: while something is running, check every 5 s so new notes show up quickly. */
export const BUSY_POLL_MS = 5_000;
/** Otherwise once a minute: keeps "há N min" fresh and notices scheduled syncs. */
export const IDLE_POLL_MS = 60_000;

export const syncCopy = {
  label: "Status da sincronização",
  reconnect: "Reconectar Gmail",
  reconnecting: "Abrindo o Google…",
  needsReconnect: "O Google encerrou o acesso. Reconecte o Gmail para continuar.",
  disconnected: "Gmail desconectado.",
  refused: "O Gmail recusou o acesso. Reconecte para tentar de novo.",
  importing: "Importando os últimos 30 dias…",
  preparing: "Preparando a primeira sincronização…",
  syncing: "Sincronizando…",
  retrying: "A sincronização falhou. Tentando de novo…",
  synced: (ago: string) => `Sincronizado ${ago}`,
  syncedRetrying: (ago: string) =>
    `Sincronizado ${ago}. A última tentativa falhou; tentando de novo.`,
} as const;

/** Errors a retry can't fix (sync stops for them): only signing in again can. */
function isRefused(error: string | null): boolean {
  return !!error && /^gmail_(forbidden|bad_request)\b/.test(error);
}

export function syncView(data: SyncStatusData, now: Date): SyncView {
  const ago = data.lastSyncedAt
    ? formatAgoInline(new Date(data.lastSyncedAt), now, data.timeZone)
    : null;

  if (data.account === "NEEDS_RECONNECT" || data.lastSyncError === "needs_reconnect") {
    return { text: syncCopy.needsReconnect, tone: "warning", reconnect: true, pollMs: null };
  }
  if (data.account !== "ACTIVE") {
    return { text: syncCopy.disconnected, tone: "warning", reconnect: false, pollMs: null };
  }
  switch (data.syncState) {
    case "FIRST_SYNC":
      return { text: syncCopy.importing, tone: "busy", reconnect: false, pollMs: BUSY_POLL_MS };
    case "SYNCING":
      return { text: syncCopy.syncing, tone: "busy", reconnect: false, pollMs: BUSY_POLL_MS };
    case "ERROR":
      if (isRefused(data.lastSyncError)) {
        return { text: syncCopy.refused, tone: "warning", reconnect: true, pollMs: IDLE_POLL_MS };
      }
      return {
        text: ago ? syncCopy.syncedRetrying(ago) : syncCopy.retrying,
        tone: "warning",
        reconnect: false,
        pollMs: IDLE_POLL_MS,
      };
    case "IDLE":
      if (!data.firstSyncDone) {
        // Signed in, import queued but not started yet.
        return { text: syncCopy.preparing, tone: "busy", reconnect: false, pollMs: BUSY_POLL_MS };
      }
      return {
        text: syncCopy.synced(ago ?? "agora"),
        tone: "ok",
        reconnect: false,
        pollMs: IDLE_POLL_MS,
      };
  }
}
