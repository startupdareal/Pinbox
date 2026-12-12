// One LlmCall row per provider request (PRD 0002 req. 55; task 2.1, D44), for Stats ›
// "Por baixo do capô". Counts and timings only: this module never receives a prompt or an
// answer, so it can't store one.

import type { LlmCallPurpose, LlmProvider, PrismaClient } from "@/generated/prisma/client";

/** Who a call is for and why. Calls without one (the eval, tests) aren't recorded. */
export type LlmCallContext = {
  userId: string;
  threadId?: string | null;
  purpose: LlmCallPurpose;
};

export type LlmCallRow = LlmCallContext & {
  provider: LlmProvider;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  ok: boolean;
};

export type RecordLlmCall = (row: LlmCallRow) => Promise<void>;

/** Characters per token when the provider reports none: the D19 rule. */
const CHARS_PER_TOKEN = 3;

export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / CHARS_PER_TOKEN);
}

const count = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

/** Writes rows with this database. */
export function llmCallRecorder(db: Pick<PrismaClient, "llmCall">): RecordLlmCall {
  return async (row) => {
    await db.llmCall.create({
      data: {
        userId: row.userId,
        threadId: row.threadId ?? null,
        purpose: row.purpose,
        provider: row.provider,
        // Model names are short; a misbehaving server can't make a row huge.
        model: row.model.slice(0, 200),
        tokensIn: count(row.tokensIn),
        tokensOut: count(row.tokensOut),
        latencyMs: count(row.latencyMs),
        ok: row.ok,
      },
    });
  };
}
