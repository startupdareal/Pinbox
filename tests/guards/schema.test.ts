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

  it("stores every token, key or secret in an encrypted (*Enc) column", () => {
    // Not secrets: Auth.js's opaque session lookup key, a masked key suffix, an expiry time.
    const allowed = new Set([
      "Session.sessionToken",
      "LlmConnection.apiKeyLast4",
      "GoogleAccount.accessTokenExpiresAt",
    ]);
    const secretLike = /token|secret|apikey|password|credential/i;
    const plain = all.filter(
      (name) => secretLike.test(name) && !name.endsWith("Enc") && !allowed.has(name),
    );
    expect(plain).toEqual([]);
  });
});
