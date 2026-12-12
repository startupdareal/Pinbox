import type { AiLanguage } from "@/generated/prisma/enums";
import { fitThread, type CleanMessage } from "../gmail/clean";
import {
  loadPrompt,
  renderPrompt,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompts/loader";

// Builds the classify-thread request for one thread (task 5.2; used by 5.3).

/** How the prompt names the AI language from Settings (PRD req. 20). */
export const AI_LANGUAGE_NAMES: Record<AiLanguage, string> = {
  PT_BR: "Brazilian Portuguese (pt-BR)",
  EN: "English",
  ES: "Spanish",
};

/** "2026-12-10 (Thursday)" in the user's time zone. */
export function todayLine(now: Date, timeZone: string): string {
  const format = (tz: string) => {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(now);
    return `${date} (${weekday})`;
  };
  try {
    return format(timeZone);
  } catch {
    return format("America/Sao_Paulo");
  }
}

function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return "America/Sao_Paulo";
  }
}

export type ClassifyInput = {
  subject: string;
  /** Cleaned messages, any order. */
  messages: readonly CleanMessage[];
  userEmail: string;
  aiLanguage: AiLanguage;
  timeZone: string;
  now: Date;
  /**
   * The user's own message is the last one and passed the pre-filter (PRD 0005 req. 7,
   * src/server/awaiting/prefilter.ts): only then may the answer be `awaiting_reply`. From
   * classify-thread.v3 on.
   */
  awaitingAllowed?: boolean;
};

/** The v3 `{{last_message}}` line (PRD 0005 req. 8). */
export function lastMessageLine(awaitingAllowed: boolean): string {
  return awaitingAllowed
    ? "In this thread the user's own message is the last one (automatic replies and bounces aside), so `awaiting_reply` is allowed."
    : "In this thread the last message is not the user's, or it doesn't qualify: never pick `awaiting_reply`.";
}

export type ClassifyPrompt = RenderedPrompt & {
  /** Older messages left out to fit the token budget (D19). */
  omitted: number;
  /** Estimated input tokens of the thread text. */
  threadTokens: number;
};

export function buildClassifyPrompt(
  input: ClassifyInput,
  template: PromptTemplate = loadPrompt("classify-thread"),
): ClassifyPrompt {
  // v1 saw UTC dates; from v2 on, message dates are in the user's time zone (D47).
  const thread = fitThread(
    input.subject,
    input.messages,
    undefined,
    template.id === "classify-thread.v1" ? undefined : safeZone(input.timeZone),
  );
  const rendered = renderPrompt(template, {
    language: AI_LANGUAGE_NAMES[input.aiLanguage],
    user_email: input.userEmail,
    today: todayLine(input.now, input.timeZone),
    time_zone: input.timeZone,
    thread: thread.text,
    // v1 and v2 don't have it, and renderPrompt refuses a value the template doesn't use.
    ...(template.variables.includes("last_message")
      ? { last_message: lastMessageLine(input.awaitingAllowed ?? false) }
      : {}),
  });
  return { ...rendered, omitted: thread.omitted, threadTokens: thread.tokens };
}
