import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Static checks on prisma/schema.prisma for two PRD rules:
// - email bodies are never stored (§7, "Store as little as possible");
// - tokens and keys are encrypted at rest (req. 4, 60), in columns named *Enc.

const schema = readFileSync(
  path.resolve(import.meta.dirname, "../../prisma/schema.prisma"),
  "utf8",
);

/** Every `model X { … }` block, with its field names. */
function models(): { model: string; fields: string[] }[] {
  return [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, model, body]) => ({
    model,
    fields: body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[a-z]\w*\s/.test(line))
      .map((line) => line.split(/\s+/)[0]),
  }));
}

const all = models().flatMap(({ model, fields }) => fields.map((field) => `${model}.${field}`));

describe("prisma schema guards", () => {
  it("finds the models (sanity check for the parser)", () => {
    expect(all).toContain("MessageMeta.fromEmail");
    expect(all).toContain("GoogleAccount.refreshTokenEnc");
  });

  it("has no column that could hold an email body", () => {
    const bodyLike = /^(body|bodies|html|snippet|content|raw|plain)/i;
    expect(all.filter((name) => bodyLike.test(name.split(".")[1]))).toEqual([]);
  });

  it("has no column that could hold a prompt or an AI response (PRD 0002 §7)", () => {
    // (Note.output, from 0001, is the validated classification shown on the conversation
    // screen, not the raw response.)
    const llmText = /^(prompt|response|completion|reply|transcript)/i;
    // A prompt's version name ("classify-thread.v2") is not its text.
    const isVersion = (name: string) =>
      name.endsWith("PromptVersion") || name.endsWith(".promptVersion");
    expect(all.filter((name) => llmText.test(name.split(".")[1]) && !isVersion(name))).toEqual([]);
  });

  it("LlmCall holds counts and timings only (PRD 0002 req. 55)", () => {
    const fields = models().find(({ model }) => model === "LlmCall")?.fields;
    expect(fields).toEqual([
      "id",
      "userId",
      "threadId",
      "purpose",
      "provider",
      "model",
      "tokensIn",
      "tokensOut",
      "latencyMs",
      "ok",
      "createdAt",
      "user",
      "thread",
    ]);
  });

  it("stores every token, key or secret in an encrypted (*Enc) column", () => {
    // Not secrets: Auth.js's opaque session lookup key, a masked key suffix, an expiry time.
    const allowed = new Set([
      "Session.sessionToken",
      "LlmConnection.apiKeyLast4",
      "GoogleAccount.accessTokenExpiresAt",
      // Token counts of an LLM call (PRD 0002 req. 55), not tokens.
      "LlmCall.tokensIn",
      "LlmCall.tokensOut",
    ]);
    const secretLike = /token|secret|apikey|password|credential/i;
    const plain = all.filter(
      (name) => secretLike.test(name) && !name.endsWith("Enc") && !allowed.has(name),
    );
    expect(plain).toEqual([]);
  });
});
