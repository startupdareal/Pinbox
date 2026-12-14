import {
  acceptBoardSuggestion,
  dismissBoardSuggestion,
  requestBoardSuggestions,
  undoBoardSuggestion,
} from "@/app/(app)/quadro/suggest-actions";
import type { SuggestionActions, SuggestionPoll } from "@/lib/board-suggestions";

// The signed-in app's "Sugerir quadros": server actions to start and answer, the two route
// handlers to poll and to mark cards as shown (PRD 0008 D202).

const POLL_URL = "/api/board-suggestions";

export const appSuggestionActions: SuggestionActions = {
  request: () => requestBoardSuggestions(),
  async poll(batchId) {
    const response = await fetch(`${POLL_URL}?batch=${encodeURIComponent(batchId)}`, {
      cache: "no-store",
    });
    if (!response.ok) return { state: "failed" };
    return (await response.json()) as SuggestionPoll;
  },
  async seen(ids) {
    try {
      await fetch(`${POLL_URL}/seen`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
        keepalive: true,
      });
    } catch {
      // A lost "seen" only delays the 7-day expiry.
    }
  },
  accept: (id) => acceptBoardSuggestion(id),
  dismiss: (id) => dismissBoardSuggestion(id),
  undo: (id) => undoBoardSuggestion(id),
};
