import { describe, expect, it } from "vitest";
import { z } from "zod";
import { threadAnalysisSchema } from "../analysis/thread-analysis";
import { relaxJsonSchema } from "./json-schema";

/** Every key used anywhere in a schema, with the path where it appears. */
function keys(node: unknown, path = "$"): string[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => keys(n, `${path}[${i}]`));
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => [
    `${path}.${k}`,
    ...(k === "properties"
      ? Object.entries(v as object).flatMap(([name, s]) => keys(s, `${path}.${name}`))
      : keys(v, `${path}.${k}`)),
  ]);
}

describe("relaxJsonSchema", () => {
  it("removes limits and writes them into the description", () => {
    expect(
      relaxJsonSchema({
        type: "object",
        properties: {
          title: { type: "string", minLength: 1, maxLength: 60, description: "The title." },
          reasons: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 },
          few: { type: "array", items: { type: "string" }, minItems: 2 },
          score: { type: "number", minimum: 0, maximum: 1 },
          day: { type: "string", format: "date", pattern: "^\\d{4}$" },
        },
        required: ["title"],
        additionalProperties: false,
      }),
    ).toEqual({
      type: "object",
      properties: {
        title: { type: "string", description: "The title. (not empty, at most 60 characters)" },
        reasons: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "(at most 3 items)",
        },
        few: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "(at least 2 items)",
        },
        score: { type: "number", description: "(minimum 0, maximum 1)" },
        day: { type: "string", format: "date" },
      },
      required: ["title"],
      additionalProperties: false,
    });
  });

  it("keeps a property that happens to be named like a keyword", () => {
    const relaxed = relaxJsonSchema({
      type: "object",
      properties: { maxLength: { type: "integer" }, pattern: { type: "string" } },
    });
    expect(relaxed.properties).toEqual({
      maxLength: { type: "integer" },
      pattern: { type: "string" },
    });
  });

  it("leaves nothing Anthropic's structured outputs reject in the thread-analysis schema", () => {
    const relaxed = relaxJsonSchema(
      z.toJSONSchema(threadAnalysisSchema) as Record<string, unknown>,
    );
    const rejected =
      /\.(minLength|maxLength|maxItems|minimum|maximum|exclusiveMinimum|exclusiveMaximum|multipleOf|pattern)$/;
    expect(keys(relaxed).filter((k) => rejected.test(k))).toEqual([]);
    const minItems = JSON.stringify(relaxed).match(/"minItems":(\d+)/g) ?? [];
    expect(minItems.every((m) => /:(0|1)$/.test(m))).toBe(true);
    // Every object still closes its properties, as Anthropic requires.
    const objects = JSON.stringify(relaxed).match(/"type":"object"/g)!.length;
    const closed = JSON.stringify(relaxed).match(/"additionalProperties":false/g)!.length;
    expect(closed).toBe(objects);
    // classify-thread.v2's events keep their limits in words (PRD 0002 req. 41).
    const events = (relaxed.properties as Record<string, Record<string, unknown>>).events;
    expect(events.description).toContain("at most 5 items");
    const item = events.items as { properties: Record<string, { description: string }> };
    expect(item.properties.title.description).toContain("at most 60 characters");
    expect(item.properties.reason.description).toContain("at most 120 characters");
  });

  it("doesn't change the input", () => {
    const schema = { type: "string", maxLength: 3 };
    relaxJsonSchema(schema);
    expect(schema).toEqual({ type: "string", maxLength: 3 });
  });
});
