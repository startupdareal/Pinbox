// The one way background jobs call the LLM for a user (task 3.8).
//
// generateForUser() loads the user's saved connection, calls the gateway, and keeps the
// connection's health in step (PRD req. 57–58, 63):
// - A failure that means the connection itself is broken (wrong or revoked key, unknown
//   model; LlmError.breaksConnection) sets it to "Erro" with that reason. Settings shows
//   the pt-BR reason, the board shows a banner (6.5), and further jobs stop calling the
//   LLM until the user fixes it and saves again (3.6 sets it back to CONNECTED).
// - Temporary failures (rate limits, outages, a bad answer) don't touch the connection:
//   the job queue retries them.
// - The update only applies to the connection the call used: if the user saved a new
//   one while the call was running, the new one is left alone.

import type { LlmCallPurpose, LlmProvider, PrismaClient } from "@/generated/prisma/client";
import { DecryptionError, secrets, type SecretBox } from "../crypto/encryption";
import { getDb } from "../db";
import { log as rootLog, type Logger } from "../log";
import { apiKeyContext } from "./connection";
import { LlmError } from "./errors";
import { generateJson, type GenerateJsonInput, type GenerateJsonResult } from "./gateway";
import type { LlmConnectionConfig } from "./types";

/** The user has no working connection: skip LLM work for now (not a job failure to retry). */
export class LlmNotConnectedError extends Error {
  constructor() {
    super("The user has no working LLM connection.");
    this.name = "LlmNotConnectedError";
  }
}

export type UserLlmDeps = {
  db: Pick<PrismaClient, "llmConnection">;
  box: SecretBox;
  generate: typeof generateJson;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): UserLlmDeps {
  return {
    db: getDb(),
    box: secrets(),
    generate: generateJson,
    now: () => new Date(),
    log: rootLog.child({ module: "llm-health" }),
  };
}

async function markError(
  deps: UserLlmDeps,
  userId: string,
  usedVersion: Date,
  kind: LlmError["kind"],
): Promise<boolean> {
  const { count } = await deps.db.llmConnection.updateMany({
    // updatedAt identifies the saved version this call used.
    where: { userId, status: "CONNECTED", updatedAt: usedVersion },
    data: { status: "ERROR", lastError: kind, lastCheckedAt: deps.now() },
  });
  if (count > 0) deps.log.warn("llm connection marked as error", { userId, kind });
  return count > 0;
}

/**
 * Calls the LLM with the user's saved connection. Throws LlmNotConnectedError when there
 * is none that works, and the gateway's LlmError otherwise (after recording a broken
 * connection).
 */
export async function generateForUser<T>(
  userId: string,
  {
    purpose,
    threadId,
    ...input
  }: Omit<GenerateJsonInput<T>, "connection" | "record"> & {
    /** What the call is for, recorded with its tokens and timing (PRD 0002 req. 55). */
    purpose: LlmCallPurpose;
    threadId?: string;
  },
  deps: UserLlmDeps = defaultDeps(),
): Promise<GenerateJsonResult<T> & { provider: LlmProvider }> {
  const row = await deps.db.llmConnection.findUnique({ where: { userId } });
  if (!row || row.status !== "CONNECTED") throw new LlmNotConnectedError();

  let apiKey: string | undefined;
  if (row.apiKeyEnc) {
    try {
      apiKey = await deps.box.decrypt(row.apiKeyEnc, apiKeyContext(userId));
    } catch (error) {
      if (!(error instanceof DecryptionError)) throw error;
      // The stored key can't be read (e.g. its encryption key is gone): the user must
      // enter it again, exactly as if it had been rejected.
      await markError(deps, userId, row.updatedAt, "AUTH");
      throw new LlmNotConnectedError();
    }
  }
  const connection: LlmConnectionConfig = {
    provider: row.provider,
    model: row.model ?? undefined,
    baseUrl: row.baseUrl ?? undefined,
    deployment: row.deployment ?? undefined,
    apiKey,
  };

  try {
    const record = { userId, threadId: threadId ?? null, purpose };
    return { ...(await deps.generate({ ...input, connection, record })), provider: row.provider };
  } catch (error) {
    if (error instanceof LlmError && error.breaksConnection) {
      await markError(deps, userId, row.updatedAt, error.kind);
    }
    throw error;
  }
}
