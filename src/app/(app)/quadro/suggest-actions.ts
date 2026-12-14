"use server";

// "Sugerir quadros" (PRD 0008): the panel's server actions. Server actions are public
// endpoints: each one checks the session and the input itself.

import { requireUser } from "@/server/auth/session";
import { startSuggestions, type SuggestionStart } from "@/server/boards/suggest";

/**
 * The panel asks for suggestions (req. 16, D202): a reused batch, a queued job to poll, or
 * why not (too few post-its, the daily limit, no AI connection). Never calls the AI here.
 */
export async function requestBoardSuggestions(): Promise<SuggestionStart> {
  const user = await requireUser();
  return startSuggestions(user.id);
}
