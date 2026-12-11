// LLM failures, sorted into the kinds the UI explains (PRD req. 58, D8) and the
// worker acts on (PRD req. 63). Same names as the LlmErrorKind database enum.

import type { LlmErrorKind } from "@/generated/prisma/enums";

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    /** For logs: short and free of prompts, keys and model output. */
    message: string,
    readonly options: {
      status?: number;
      retryAfterMs?: number;
      /**
       * The provider's own error type and message. Never logged in general (the logger
       * keeps only name, message and stack; the message can echo the prompt): only the
       * connection test, whose prompt is fixed, writes it out.
       */
      providerReason?: string;
      /** The call ran out of time (or was cancelled), as opposed to a refused connection. */
      timedOut?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "LlmError";
  }

  /** Worth trying again later: the provider was busy or unreachable. */
  get retryable(): boolean {
    return this.kind === "RATE_LIMITED" || this.kind === "UNREACHABLE";
  }

  /**
   * The connection itself is broken (wrong key, unknown model): mark it "Erro" and wait
   * for the user to fix it in Settings (task 3.8).
   */
  get breaksConnection(): boolean {
    return this.kind === "AUTH" || this.kind === "MODEL_NOT_FOUND";
  }
}

/** Maps an HTTP status from a provider to an error kind. Adapters refine special cases. */
export function kindFromStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 403) return "AUTH";
  if (status === 404) return "MODEL_NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  if (status === 408 || status >= 500) return "UNREACHABLE";
  return "UNKNOWN";
}
