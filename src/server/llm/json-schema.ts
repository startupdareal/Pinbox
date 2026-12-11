// Structured-output modes accept only part of JSON Schema. Anthropic rejects string
// length limits, numeric limits and array limits beyond minItems 0/1 with a 400; Gemini's
// responseJsonSchema documents a subset too. `relaxJsonSchema` removes those keywords and
// writes each limit into the field's description, so the model still sees it. The gateway
// validates every answer with the full Zod schema, so nothing is enforced less.

type Node = Record<string, unknown>;

/** Keywords removed everywhere, with how to describe the limit they carried. */
const DESCRIBED: Record<string, (value: unknown) => string> = {
  maxLength: (v) => `at most ${v} characters`,
  minLength: (v) => (v === 1 ? "not empty" : `at least ${v} characters`),
  maxItems: (v) => `at most ${v} items`,
  minimum: (v) => `minimum ${v}`,
  maximum: (v) => `maximum ${v}`,
  exclusiveMinimum: (v) => `more than ${v}`,
  exclusiveMaximum: (v) => `less than ${v}`,
  multipleOf: (v) => `a multiple of ${v}`,
};
/** Removed without a note: `format` (date, email…) says the same thing in a supported way. */
const DROPPED = new Set(["pattern"]);

function relaxNode(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(relaxNode);
  if (!node || typeof node !== "object") return node;

  const out: Node = {};
  const notes: string[] = [];
  for (const [key, value] of Object.entries(node as Node)) {
    if (DROPPED.has(key)) continue;
    if (key in DESCRIBED) {
      notes.push(DESCRIBED[key](value));
      continue;
    }
    if (key === "minItems" && typeof value === "number" && value > 1) {
      notes.push(`at least ${value} items`);
      out.minItems = 1;
      continue;
    }
    // `properties` maps names to schemas: relax the schemas, keep the names.
    if (key === "properties" && value && typeof value === "object") {
      out.properties = Object.fromEntries(
        Object.entries(value as Node).map(([name, schema]) => [name, relaxNode(schema)]),
      );
      continue;
    }
    out[key] = relaxNode(value);
  }
  if (notes.length > 0) {
    const limits = `(${notes.join(", ")})`;
    const description = typeof out.description === "string" ? out.description.trim() : "";
    out.description = description ? `${description} ${limits}` : limits;
  }
  return out;
}

/** A copy of `schema` without the keywords structured-output modes reject. */
export function relaxJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  return relaxNode(schema) as Record<string, unknown>;
}
