// `pnpm eval:boards`: runs the six made-up inboxes in ./cases.ts through the board-suggest
// prompt on a model you choose and prints what was found (PRD 0008 §7, D217).
//
// The connection comes from the same EVAL_* variables as `pnpm eval` (see
// evals/classify-thread/run.ts), never from the database.
//
// Options:
//   --dry-run    answer every case with its expected themes through a fake adapter: checks
//                the pipeline (prompt, schema, checks, scoring) without an AI account.
//   --only <id>  run one case (repeatable).
//
// Every real run sends the six fake inboxes to the provider and is billed by it. Nothing
// is written to the database.

import { checkSuggestions, suggestionsSchema, type RawSuggestion } from "@/lib/board-suggestions";
import { AI_LANGUAGE_NAMES } from "@/server/analysis/classify-prompt";
import { suggestionPromptValues } from "@/server/boards/suggest";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import type { LlmAdapters, LlmConnectionConfig } from "@/server/llm/types";
import { createLogger } from "@/server/log";
import { loadPrompt, renderPrompt } from "@/server/prompts/loader";
import { connectionFromEnv } from "../classify-thread/run";
import { cases, type BoardEvalCase } from "./cases";
import { buildBoardReport, formatBoardReport, type BoardCaseResult } from "./score";

const MAX_OUTPUT_TOKENS = 1_500;

/** The prompt the job would send for this inbox. */
export function boardPrompt(c: BoardEvalCase) {
  return renderPrompt(
    loadPrompt("board-suggest"),
    suggestionPromptValues({
      language: AI_LANGUAGE_NAMES.PT_BR,
      notes: c.notes,
      boards: c.boards,
      dismissed: c.dismissed,
    }),
  );
}

/** A valid answer made of the case's expected themes, for --dry-run. */
export function expectedAnswer(c: BoardEvalCase): { suggestions: RawSuggestion[] } {
  return {
    suggestions: c.themes.map((theme) => ({
      name: theme.name,
      goal: `Acompanhar tudo sobre ${theme.name.toLowerCase()}`,
      about: `Post-its sobre ${theme.name.toLowerCase()}`,
      noteIds: theme.refs,
    })),
  };
}

export async function runBoardEval(options: {
  selected: BoardEvalCase[];
  connection: LlmConnectionConfig;
  adapters?: LlmAdapters;
}): Promise<{ results: BoardCaseResult[]; inputTokens: number; outputTokens: number }> {
  const log = createLogger({ level: "error", sink: () => {} });
  const results: BoardCaseResult[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  for (const c of options.selected) {
    const prompt = boardPrompt(c);
    const inputIds = new Set(c.notes.map((n) => n.ref));
    try {
      const answer = await generateJson(
        {
          connection: options.connection,
          schema: suggestionsSchema,
          schemaName: "board_suggestions",
          system: prompt.system,
          prompt: prompt.prompt,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        },
        options.adapters ? { adapters: options.adapters, log } : undefined,
      );
      inputTokens += answer.usage.inputTokens;
      outputTokens += answer.usage.outputTokens;
      const raw = answer.data.suggestions;
      results.push({
        id: c.id,
        kept: checkSuggestions(raw, {
          inputIds,
          blockedNames: [...c.boards.map((b) => b.name), ...c.dismissed],
        }),
        proposed: raw.length,
        unknownIds: raw.flatMap((s) => s.noteIds).filter((id) => !inputIds.has(id.trim())).length,
      });
    } catch (error) {
      if (error instanceof LlmError && error.breaksConnection) throw error;
      const kind = error instanceof LlmError ? error.kind : "ERROR";
      results.push({ id: c.id, kept: null, proposed: 0, unknownIds: 0, error: kind });
    }
  }
  return { results, inputTokens, outputTokens };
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
      OLLAMA: createFakeAdapter(selected.map((c) => JSON.stringify(expectedAnswer(c)))),
    };
  } else {
    connection = connectionFromEnv();
  }

  const model = connection.model ?? connection.deployment ?? "";
  console.log(`Running ${selected.length} inboxes on ${connection.provider} ${model}…`);
  const started = Date.now();
  const { results, inputTokens, outputTokens } = await runBoardEval({
    selected,
    connection,
    adapters,
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    formatBoardReport(
      buildBoardReport(selected, results),
      `\nboard-suggest eval: ${connection.provider} ${model}, ${seconds}s` +
        (dryRun ? "" : `, ${inputTokens} input + ${outputTokens} output tokens`),
    ),
  );
}

// Only when run as a script, not when a test imports it.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("evals/board-suggest/run.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
