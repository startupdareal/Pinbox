// The "Cobrar resposta" dialog's text (PRD 0005 req. 27, D111). Runs when the dialog opens:
// re-reads the thread from Gmail (threads.get, read-only), cleans the user's last message
// as process-thread does, and asks the user's AI for two or three sentences.
//
// The text goes back to the browser and nowhere else: it is never stored, never logged,
// and the LlmCall row (purpose NUDGE) keeps token counts and timings only.

import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { FEATURE_LOCKED } from "@/lib/features";
import { featuresFor } from "../account/features";
import { todayLine } from "../analysis/classify-prompt";
import { GoogleReconnectRequired } from "../auth/google-tokens";
import { getDb } from "../db";
import { cleanMessage } from "../gmail/clean";
import { createGmailClient, GmailApiError, type GmailClient } from "../gmail/client";
import { visibleMessages } from "../gmail/save-thread";
import { LlmError } from "../llm/errors";
import { generateForUser, LlmNotConnectedError } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { loadPrompt, renderPrompt } from "../prompts/loader";
import { OPEN_CYCLE } from "./cycle";

export const NUDGE_TEXT_MAX = 600;
const MAX_OUTPUT_TOKENS = 600;

export const nudgeTextSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1)
      .max(NUDGE_TEXT_MAX)
      .describe("Two or three sentences, plain text, in the language of the user's email."),
  })
  .strict();

export type NudgeTextResult =
  | { ok: true; text: string }
  | { ok: false; reason: "not_found" | "no_llm" | "failed" }
  /** "Cobrança de resposta" is off for this user (PRD 0010 req. 12). */
  | { ok: false; error: typeof FEATURE_LOCKED };

export type NudgeTextDeps = {
  db: Pick<PrismaClient, "note" | "googleAccount" | "settings" | "llmConnection" | "userFeature">;
  gmail: (userId: string) => Pick<GmailClient, "getThread">;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): NudgeTextDeps {
  return {
    db: getDb(),
    gmail: (userId) => createGmailClient(userId),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ module: "nudge-text" }),
  };
}

export async function writeNudgeText(
  userId: string,
  noteId: string,
  deps: NudgeTextDeps = defaultDeps(),
): Promise<NudgeTextResult> {
  // First thing (req. 12): no Gmail read, no AI call, nothing written.
  if (!(await featuresFor(deps.db, userId)).followUpNudge)
    return { ok: false, error: FEATURE_LOCKED };
  const note = await deps.db.note.findFirst({
    where: { id: noteId, userId, category: "AWAITING_REPLY", status: "OPEN" },
    select: {
      threadId: true,
      thread: { select: { gmailThreadId: true } },
      followUps: {
        where: OPEN_CYCLE,
        orderBy: { sentAt: "desc" },
        take: 1,
        select: {
          sentAt: true,
          lastNudgeAt: true,
          waitFor: true,
          recipientName: true,
          recipientEmail: true,
        },
      },
    },
  });
  const cycle = note?.followUps[0];
  if (!note || !cycle) return { ok: false, reason: "not_found" };

  const [account, settings, connection] = await Promise.all([
    deps.db.googleAccount.findUnique({ where: { userId }, select: { email: true, status: true } }),
    deps.db.settings.findUnique({ where: { userId }, select: { timeZone: true } }),
    deps.db.llmConnection.findUnique({ where: { userId }, select: { status: true } }),
  ]);
  // No working AI: don't spend a Gmail call on a text nobody can write.
  if (connection?.status !== "CONNECTED") return { ok: false, reason: "no_llm" };
  if (!account || account.status !== "ACTIVE") return { ok: false, reason: "failed" };
  const timeZone = settings?.timeZone ?? "America/Sao_Paulo";
  const log = deps.log.child({ userId, threadId: note.threadId });

  let thread;
  try {
    thread = await deps.gmail(userId).getThread(note.thread.gmailThreadId, { format: "full" });
  } catch (error) {
    if (error instanceof GmailApiError || error instanceof GoogleReconnectRequired) {
      log.warn("nudge text: thread not readable", {
        kind: error instanceof GmailApiError ? error.kind : "RECONNECT",
      });
      return { ok: false, reason: "failed" };
    }
    throw error;
  }
  const last = visibleMessages(thread, account.email)
    .filter((m) => m.isFromUser)
    .at(-1);
  if (!last) return { ok: false, reason: "not_found" };
  const message = cleanMessage(last);

  const rendered = renderPrompt(loadPrompt("nudge-text"), {
    recipient_name: cycle.recipientName?.trim() || cycle.recipientEmail,
    // "2026-12-03 (Thursday)": the prompt asks for the date in the email's own format.
    sent_on: todayLine(last.sentAt, timeZone),
    today: todayLine(deps.now(), timeZone),
    wait_for: cycle.waitFor,
    message: message.text,
  });
  try {
    const result = await deps.generate(userId, {
      schema: nudgeTextSchema,
      schemaName: "nudge_text",
      purpose: "NUDGE",
      threadId: note.threadId,
      system: rendered.system,
      prompt: rendered.prompt,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      temperature: 0.3,
    });
    log.info("nudge text written", { promptVersion: rendered.id });
    return { ok: true, text: result.data.text };
  } catch (error) {
    if (error instanceof LlmNotConnectedError) return { ok: false, reason: "no_llm" };
    if (error instanceof LlmError) {
      log.warn("nudge text failed", { kind: error.kind });
      return { ok: false, reason: "failed" };
    }
    throw error;
  }
}
