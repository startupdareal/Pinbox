// `pnpm eval`: runs the labeled threads in ./cases.ts through the classify-thread prompt
// on a model you choose and prints the accuracy per category (task 5.6).
//
// The connection comes from environment variables (or .env.local), never from the
// database, so the eval doesn't depend on any user's saved connection:
//
//   EVAL_PROVIDER    ANTHROPIC | OPENAI | AZURE_OPENAI | OLLAMA | OPENAI_COMPATIBLE | GEMINI
//   EVAL_MODEL       model name (not for Azure OpenAI)
//   EVAL_API_KEY     the provider's key (optional for Ollama)
//   EVAL_BASE_URL    server address: Azure OpenAI, Ollama, OpenAI-compatible
//   EVAL_DEPLOYMENT  Azure OpenAI deployment
//
// Options:
//   --dry-run    answer every case with its own label through a fake adapter: checks the
//                pipeline (prompt, schema, scoring) without an AI account. Scores 100%.
//   --only <id>  run one case (repeatable).
//
// Every real run sends the 22 fake threads to the provider and is billed by it. The
// threads are made up; no real mail is involved. Nothing is written to the database.

import { LlmProvider } from "@/generated/prisma/enums";
import { buildClassifyPrompt } from "@/server/analysis/classify-prompt";
import { awaitingCandidate } from "@/server/awaiting/prefilter";
import {
  normalizeAnalysis,
  analysisSchema,
  type ThreadAnalysis,
} from "@/server/analysis/thread-analysis";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import type { LlmAdapters, LlmConnectionConfig } from "@/server/llm/types";
import { createLogger } from "@/server/log";
import { cases, EVAL_NOW, EVAL_USER, type EvalCase } from "./cases";
import { buildReport, formatReport, type CaseResult } from "./score";

const TIME_ZONE = "America/Sao_Paulo";
const MAX_OUTPUT_TOKENS = 4_000;

/** What process-thread would tell the prompt (PRD 0005 req. 7): the pre-filter's answer. */
export function awaitingAllowedFor(c: EvalCase): boolean {
  const messages = [...c.messages]
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
    .map((m) => ({ ...m, isAutoReply: false, isBounce: false }));
  return awaitingCandidate(
    messages,
    { showAwaitingReply: true, readWindowDays: 30 },
    EVAL_USER,
    EVAL_NOW,
  ).candidate;
}

/** A valid answer carrying the case's own label, for --dry-run. */
export function labelAnswer(c: EvalCase): ThreadAnalysis {
  const { category, skip_reason, action_kind, due_date, events } = c.expected;
  return {
    category,
    skip_reason: skip_reason ?? null,
    title: c.subject.slice(0, 60),
    summary: "Resumo de teste.",
    task: category === "needs_action" ? "fazer o que foi pedido" : null,
    action_kind: action_kind ?? null,
    due_date: due_date ?? null,
    wait_for: category === "awaiting_reply" ? "resposta de teste" : null,
    recipient: null,
    waiting_on_you: [],
    key_dates: [],
    timeline: [],
    why_flagged: ["teste"],
    events: (events ?? []).map((start) => ({
      title: "Compromisso de teste",
      start,
      end: null,
      all_day: start.length === 10,
      location: null,
      participants: [],
      status: "confirmed" as const,
      reason: "Teste.",
    })),
  };
}

/** The EVAL_* connection. Shared with `pnpm eval:boards`. */
export function connectionFromEnv(): LlmConnectionConfig {
  const provider = process.env.EVAL_PROVIDER;
  if (!provider || !(provider in LlmProvider)) {
    throw new Error(
      `Set EVAL_PROVIDER to one of ${Object.keys(LlmProvider).join(", ")} (or use --dry-run).`,
    );
  }
  const config: LlmConnectionConfig = {
    provider: provider as LlmProvider,
    model: process.env.EVAL_MODEL || undefined,
    apiKey: process.env.EVAL_API_KEY || undefined,
    baseUrl: process.env.EVAL_BASE_URL || undefined,
    deployment: process.env.EVAL_DEPLOYMENT || undefined,
  };
  if (config.provider !== "AZURE_OPENAI" && !config.model) throw new Error("Set EVAL_MODEL.");
  return config;
}

function parseArgs(argv: string[]) {
  const only: string[] = [];
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") dryRun = true;
    else if (argv[i] === "--only" && argv[i + 1]) only.push(argv[++i]);
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  return { dryRun, only };
}

export async function runEval(options: {
  selected: EvalCase[];
  connection: LlmConnectionConfig;
  adapters?: LlmAdapters;
}): Promise<{ results: CaseResult[]; inputTokens: number; outputTokens: number }> {
  const log = createLogger({ level: "error", sink: () => {} });
  const results: CaseResult[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  for (const c of options.selected) {
    const awaitingAllowed = awaitingAllowedFor(c);
    const prompt = buildClassifyPrompt({
      subject: c.subject,
      messages: c.messages,
      userEmail: EVAL_USER,
      aiLanguage: "PT_BR",
      timeZone: TIME_ZONE,
      now: EVAL_NOW,
      awaitingAllowed,
    });
    try {
      const answer = await generateJson(
        {
          connection: options.connection,
          schema: analysisSchema(awaitingAllowed),
          schemaName: "thread_analysis",
          system: prompt.system,
          prompt: prompt.prompt,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        },
        options.adapters ? { adapters: options.adapters, log } : undefined,
      );
      inputTokens += answer.usage.inputTokens;
      outputTokens += answer.usage.outputTokens;
      results.push({ id: c.id, expected: c.expected, actual: normalizeAnalysis(answer.data) });
    } catch (error) {
      // An auth or model error will fail every case: stop at the first.
      if (error instanceof LlmError && error.breaksConnection) throw error;
      const kind = error instanceof LlmError ? error.kind : "ERROR";
      results.push({ id: c.id, expected: c.expected, actual: null, error: kind });
    }
  }
  return { results, inputTokens, outputTokens };
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  const { dryRun, only } = parseArgs(process.argv.slice(2));
  const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases;
  const unknown = only.filter((id) => !cases.some((c) => c.id === id));
  if (unknown.length) throw new Error(`Unknown case: ${unknown.join(", ")}`);

  let connection: LlmConnectionConfig;
  let adapters: LlmAdapters | undefined;
  if (dryRun) {
    connection = { provider: "OLLAMA", model: "dry-run" };
    adapters = {
      OLLAMA: createFakeAdapter(selected.map((c) => JSON.stringify(labelAnswer(c)))),
    };
  } else {
    connection = connectionFromEnv();
  }

  const model = connection.model ?? connection.deployment ?? "";
  console.log(`Running ${selected.length} cases on ${connection.provider} ${model}…`);
  const started = Date.now();
  const { results, inputTokens, outputTokens } = await runEval({ selected, connection, adapters });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    formatReport(
      buildReport(results),
      `\nclassify-thread eval: ${connection.provider} ${model}, ${seconds}s` +
        (dryRun ? "" : `, ${inputTokens} input + ${outputTokens} output tokens`),
    ),
  );
}

// Only when run as a script, not when a test imports it.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("evals/classify-thread/run.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
