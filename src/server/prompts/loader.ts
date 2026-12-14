import { readFileSync } from "node:fs";
import path from "node:path";

// Prompts live in versioned Markdown files, `prompts/<name>.v<N>.md` (PRD §7, task 5.2).
// A changed prompt is a new file and a bump in PROMPT_VERSIONS, never an edit: every note
// stores the version ID that produced it ("classify-thread.v1"), so results can be
// compared across prompt versions and old notes can be re-run on purpose.
//
// File format:
//
//   <!-- Comments for people. Removed before sending. -->
//   ## System
//   Instructions…
//   ## User
//   The request, with {{variables}}.
//
// Both sections are required. `{{name}}` is filled by renderPrompt; a value is inserted
// as-is and never scanned again, so email text containing "{{…}}" stays text.

/** The version of each prompt in use. Bump after adding the new file. */
export const PROMPT_VERSIONS = {
  // v2 (PRD 0002 req. 41): adds `events` and local message dates.
  // v3 (PRD 0005 req. 8): adds `awaiting_reply`, `wait_for` and `recipient`. v1, v2 stay loadable.
  "classify-thread": 3,
  // v2: the count of Hora de cobrar post-its (PRD 0005 req. 29).
  "daily-summary": 2,
  // PRD 0005 req. 27, D111: the follow-up text in the "Cobrar resposta" dialog.
  "nudge-text": 1,
  "board-name": 1,
  "board-relevance": 1,
  // PRD 0008 req. 14: "Sugerir quadros".
  "board-suggest": 1,
} as const;

export type PromptName = keyof typeof PROMPT_VERSIONS;

export type PromptTemplate = {
  /** "classify-thread.v1": saved with every result (Note.promptVersion). */
  id: string;
  system: string;
  user: string;
  /** Every {{variable}} the template uses, in order of first use. */
  variables: string[];
};

export type RenderedPrompt = { id: string; system: string; prompt: string };

export class PromptError extends Error {
  override name = "PromptError";
}

const VARIABLE = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;
const SECTION = /^##[ \t]+(System|User)[ \t]*$/gim;

/** Parses a prompt file's text. Exported for tests. */
export function parsePrompt(id: string, source: string): PromptTemplate {
  const text = source.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n");
  const headings = [...text.matchAll(SECTION)];
  const names = headings.map((m) => m[1].toLowerCase());
  if (names.join(",") !== "system,user") {
    throw new PromptError(`${id}: needs exactly "## System" then "## User" sections.`);
  }
  const [system, user] = headings.map((m, i) =>
    text.slice(m.index + m[0].length, headings[i + 1]?.index ?? text.length).trim(),
  );
  if (!system || !user) throw new PromptError(`${id}: a section is empty.`);
  const variables = [...new Set([...`${system}\n${user}`.matchAll(VARIABLE)].map((m) => m[1]))];
  return { id, system, user, variables };
}

/** Fills the template. Every variable needs a value and every value must be used. */
export function renderPrompt(
  template: PromptTemplate,
  values: Record<string, string>,
): RenderedPrompt {
  const missing = template.variables.filter((name) => !(name in values));
  const unused = Object.keys(values).filter((name) => !template.variables.includes(name));
  if (missing.length || unused.length) {
    throw new PromptError(
      `${template.id}: ${[
        missing.length ? `missing ${missing.join(", ")}` : "",
        unused.length ? `not in the template: ${unused.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("; ")}.`,
    );
  }
  // One pass with a function: inserted values are not scanned for {{…}} again.
  const fill = (text: string) => text.replace(VARIABLE, (_match, name: string) => values[name]);
  return { id: template.id, system: fill(template.system), prompt: fill(template.user) };
}

const cache = new Map<string, PromptTemplate>();

/** The folder with the prompt files. The web app and the worker both run from the repo root. */
export function promptsDir(): string {
  return path.join(process.cwd(), "prompts");
}

/** Reads (once per process) the version in use of a prompt, or an older `version`. */
export function loadPrompt(
  name: PromptName,
  dir = promptsDir(),
  version: number = PROMPT_VERSIONS[name],
): PromptTemplate {
  const id = `${name}.v${version}`;
  const file = path.join(dir, `${id}.md`);
  const cached = cache.get(file);
  if (cached) return cached;
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    throw new PromptError(`${id}: prompt file not found (${file}).`);
  }
  const template = parsePrompt(id, source);
  cache.set(file, template);
  return template;
}
