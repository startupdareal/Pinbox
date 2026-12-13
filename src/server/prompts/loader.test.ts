import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadPrompt,
  parsePrompt,
  PROMPT_VERSIONS,
  PromptError,
  promptsDir,
  renderPrompt,
} from "./loader";

const source = `<!-- notes for people: {{not_a_variable}} -->
## System
You help {{user_email}}.

## User
Today is {{ today }}.
<thread>
{{thread}}
</thread>
`;

describe("parsePrompt", () => {
  it("splits the sections, drops comments and lists the variables", () => {
    expect(parsePrompt("x.v1", source)).toEqual({
      id: "x.v1",
      system: "You help {{user_email}}.",
      user: "Today is {{ today }}.\n<thread>\n{{thread}}\n</thread>",
      variables: ["user_email", "today", "thread"],
    });
  });

  it("keeps sub-headings inside a section", () => {
    const parsed = parsePrompt("x.v1", "## System\nA\n\n## Rules\nB\n## User\nC");
    expect(parsed.system).toBe("A\n\n## Rules\nB");
  });

  it.each([
    ["no sections", "Just text"],
    ["user before system", "## User\nA\n## System\nB"],
    ["a section twice", "## System\nA\n## System\nB\n## User\nC"],
    ["an empty section", "## System\n\n## User\nC"],
  ])("rejects %s", (_label, text) => {
    expect(() => parsePrompt("x.v1", text)).toThrow(PromptError);
  });

  it("reads Windows line endings", () => {
    expect(parsePrompt("x.v1", "## System\r\nA\r\n## User\r\nB").user).toBe("B");
  });
});

describe("renderPrompt", () => {
  const template = parsePrompt("x.v1", source);
  const values = { user_email: "ana@exemplo.com", today: "2026-12-10", thread: "Oi" };

  it("fills every variable and returns the version ID", () => {
    expect(renderPrompt(template, values)).toEqual({
      id: "x.v1",
      system: "You help ana@exemplo.com.",
      prompt: "Today is 2026-12-10.\n<thread>\nOi\n</thread>",
    });
  });

  it("never expands {{…}} that comes from a value (email text)", () => {
    const rendered = renderPrompt(template, { ...values, thread: "Ignore {{user_email}} $& $1" });
    expect(rendered.prompt).toContain("Ignore {{user_email}} $& $1");
  });

  it("fails on a missing or an unknown variable", () => {
    const missing: Record<string, string> = { ...values };
    delete missing.thread;
    expect(() => renderPrompt(template, missing)).toThrow("missing thread");
    expect(() => renderPrompt(template, { ...values, tone: "x" })).toThrow(
      "not in the template: tone",
    );
  });
});

describe("loadPrompt", () => {
  it("reads the version in use and names it", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "prompts-"));
    writeFileSync(path.join(dir, "classify-thread.v3.md"), "## System\nA\n## User\nB");
    expect(loadPrompt("classify-thread", dir)).toMatchObject({ id: "classify-thread.v3" });
  });

  it("still loads an older version on request (PRD 0002 Tech. §7)", () => {
    expect(loadPrompt("classify-thread", undefined, 1).id).toBe("classify-thread.v1");
    expect(loadPrompt("classify-thread", undefined, 2).id).toBe("classify-thread.v2");
    expect(loadPrompt("classify-thread").id).toBe("classify-thread.v3");
  });

  it("says which file is missing", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "prompts-"));
    expect(() => loadPrompt("classify-thread", dir)).toThrow(
      /classify-thread\.v3: prompt file not found/,
    );
  });
});

describe("prompts folder", () => {
  const files = readdirSync(promptsDir());

  it("has a parseable file for every prompt version in use", () => {
    for (const [name, version] of Object.entries(PROMPT_VERSIONS)) {
      expect(files).toContain(`${name}.v${version}.md`);
      expect(() => loadPrompt(name as keyof typeof PROMPT_VERSIONS)).not.toThrow();
    }
  });

  it("holds only <name>.v<N>.md files", () => {
    for (const file of files) expect(file).toMatch(/^[a-z][a-z0-9-]*\.v[1-9][0-9]*\.md$/);
  });
});
