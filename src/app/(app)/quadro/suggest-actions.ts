"use server";

// "Sugerir quadros" (PRD 0008): the panel's server actions. Server actions are public
// endpoints: each one checks the session and the input itself.

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import {
  acceptSuggestion,
  dismissSuggestion,
  undoSuggestion,
  type AcceptResult,
  type AnswerResult,
} from "@/server/boards/answer-suggestion";
import { startSuggestions, type SuggestionStart } from "@/server/boards/suggest";
import { getDb } from "@/server/db";
import { getFeatures } from "@/server/account/features";
import { FEATURE_LOCKED } from "@/lib/features";

const id = z.uuid();
const notFound = { ok: false, reason: "not_found" } as const;
const locked = { ok: false, error: FEATURE_LOCKED } as const;

/** PRD 0010 req. 16 (D240): every action checks the flag before it reads or writes. */
async function suggestionsOff(userId: string): Promise<boolean> {
  return !(await getFeatures(userId)).boardSuggestions;
}

/**
 * The panel asks for suggestions (req. 16, D202): a reused batch, a queued job to poll, or
 * why not (too few post-its, the daily limit, no AI connection). Never calls the AI here.
 */
export async function requestBoardSuggestions(): Promise<SuggestionStart> {
  const user = await requireUser();
  if (await suggestionsOff(user.id)) return { state: "locked", error: FEATURE_LOCKED };
  return startSuggestions(user.id);
}

/** "Criar" (req. 19, D218): the page refreshes, so the board shows in "Meus quadros" at once. */
export async function acceptBoardSuggestion(suggestionId: string): Promise<AcceptResult> {
  const user = await requireUser();
  if (await suggestionsOff(user.id)) return locked;
  const parsed = id.safeParse(suggestionId);
  if (!parsed.success) return notFound;
  const result = await acceptSuggestion(user.id, parsed.data);
  if (result.ok) refresh();
  return result;
}

/** "Agora não" (req. 21). */
export async function dismissBoardSuggestion(suggestionId: string): Promise<AnswerResult> {
  const user = await requireUser();
  if (await suggestionsOff(user.id)) return locked;
  const parsed = id.safeParse(suggestionId);
  if (!parsed.success) return notFound;
  return dismissSuggestion(getDb(), user.id, parsed.data);
}

/** "Desfazer" in the toast after "Criar" (req. 20, D201). */
export async function undoBoardSuggestion(suggestionId: string): Promise<AnswerResult> {
  const user = await requireUser();
  if (await suggestionsOff(user.id)) return locked;
  const parsed = id.safeParse(suggestionId);
  if (!parsed.success) return notFound;
  const result = await undoSuggestion(getDb(), user.id, parsed.data);
  if (result.ok) refresh();
  return result;
}
