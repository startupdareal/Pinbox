// The LLM gateway (PRD req. 64): every LLM call in Pinbox goes through generateJson().
// Send a prompt and a Zod schema; get back data that matches the schema, or an LlmError.
//
// - The schema becomes JSON Schema for the provider; the answer is checked with Zod.
// - An answer that isn't valid JSON for the schema is retried once, with a note saying
//   what was wrong (PRD req. 19). A second bad answer is INVALID_OUTPUT.
// - Provider failures (auth, rate limits…) are not retried here: the job queue retries
//   with backoff, and the connection-health code decides what the user sees.
// - Logs name the provider, model, schema, attempts and token counts. Never prompts,
//   answers or keys.

import { z } from "zod";
import { log as rootLog, type Logger } from "../log";
import type { LlmProvider } from "@/generated/prisma/enums";
import { LlmError } from "./errors";
import { adapters as defaultAdapters } from "./registry";
import type { AdapterRequest, LlmAdapters, LlmConnectionConfig } from "./types";

const DEFAULT_TIMEOUT_MS = 60_000;
/**
 * Models on the user's own machine or server: a large one can take over a minute just to
 * load (a 27B Ollama model took 57 s cold), so they get far longer than hosted APIs.
 */
export const LOCAL_PROVIDERS: ReadonlySet<LlmProvider> = new Set(["OLLAMA", "OPENAI_COMPATIBLE"]);
const LOCAL_TIMEOUT_MS = 300_000;

/** How long one call may take when the caller doesn't say. */
export function defaultTimeoutMs(provider: LlmProvider): number {
  return LOCAL_PROVIDERS.has(provider) ? LOCAL_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}
const MAX_ATTEMPTS = 2;

export type GenerateJsonInput<T> = {
  connection: LlmConnectionConfig;
  /** What the answer must match. */
  schema: z.ZodType<T>;
  /** Short identifier for the output, e.g. "thread_analysis" (letters, digits, _ and -). */
  schemaName: string;
  system?: string;
  prompt: string;
  maxOutputTokens: number;
  /** Default 0: classification and summaries should be stable, not creative. */
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type GenerateJsonResult<T> = {
  data: T;
  model: string;
  attempts: number;
  usage: { inputTokens: number; outputTokens: number };
};

export type GatewayDeps = { adapters: LlmAdapters; log: Logger };

const defaultDeps = (): GatewayDeps => ({
  adapters: defaultAdapters,
  log: rootLog.child({ module: "llm" }),
});

/** Removes a ```json … ``` fence, which some models add despite instructions. */
export function stripCodeFence(text: string): string {
  const match = /^\s*```(?:json)?\s*\n?([\s\S]*?)\n?```\s*$/i.exec(text);
  return (match ? match[1] : text).trim();
}

type Parsed<T> = { ok: true; data: T } | { ok: false; problem: string };

function parseAnswer<T>(text: string, schema: z.ZodType<T>): Parsed<T> {
  let value: unknown;
  try {
    value = JSON.parse(stripCodeFence(text));
  } catch {
    return { ok: false, problem: "The answer was not valid JSON." };
  }
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  // Paths and messages only, never the values: the retry note must not echo email text.
  const issues = result.error.issues
    .slice(0, 10)
    .map((issue) => `- ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
  return { ok: false, problem: `The JSON did not match the schema:\n${issues}` };
}

function retryPrompt(prompt: string, problem: string): string {
  return (
    `${prompt}\n\n` +
    `Your previous answer could not be used. ${problem}\n` +
    "Answer again with only a JSON object that matches the schema exactly, with no other text."
  );
}

export async function generateJson<T>(
  input: GenerateJsonInput<T>,
  deps: GatewayDeps = defaultDeps(),
): Promise<GenerateJsonResult<T>> {
  const { connection, schema, schemaName } = input;
  const adapter = deps.adapters[connection.provider];
  if (!adapter) {
    throw new LlmError("UNKNOWN", `No adapter for provider ${connection.provider}.`);
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(schemaName)) {
    throw new Error(`Invalid schemaName: ${schemaName}`);
  }

  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  const signal = AbortSignal.any(
    [
      AbortSignal.timeout(input.timeoutMs ?? defaultTimeoutMs(connection.provider)),
      input.signal,
    ].filter((s): s is AbortSignal => s !== undefined),
  );
  const usage = { inputTokens: 0, outputTokens: 0 };
  const context = { provider: connection.provider, schema: schemaName };
  let prompt = input.prompt;
  let problem = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const request: AdapterRequest = {
      system: input.system,
      prompt,
      schemaName,
      jsonSchema,
      maxOutputTokens: input.maxOutputTokens,
      temperature: input.temperature ?? 0,
      signal,
    };
    const started = Date.now();
    let result;
    try {
      result = await adapter.generate(connection, request);
    } catch (error) {
      // Out of time (or cancelled) wins over however the adapter labelled it: adapters
      // see an abort as a failed fetch and would call it unreachable.
      const llmError = signal.aborted
        ? new LlmError("UNREACHABLE", "The LLM call timed out or was cancelled.", {
            timedOut: true,
          })
        : error instanceof LlmError
          ? error
          : // Adapters should map their errors; anything else is a bug.
            new LlmError("UNKNOWN", "Unexpected adapter error.");
      deps.log.warn("llm call failed", { ...context, attempt, kind: llmError.kind, err: error });
      throw llmError;
    }

    usage.inputTokens += result.usage?.inputTokens ?? 0;
    usage.outputTokens += result.usage?.outputTokens ?? 0;
    const parsed = parseAnswer(result.text, schema);
    deps.log.info("llm call", {
      ...context,
      model: result.model,
      attempt,
      valid: parsed.ok,
      ms: Date.now() - started,
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
    });
    if (parsed.ok) return { data: parsed.data, model: result.model, attempts: attempt, usage };

    problem = parsed.problem;
    prompt = retryPrompt(input.prompt, problem);
  }

  throw new LlmError("INVALID_OUTPUT", `The model's answer didn't match ${schemaName} twice.`);
}
