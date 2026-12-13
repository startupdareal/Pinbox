import { describe, expect, it } from "vitest";
import { GRANT_USAGE, parseGrantArgs } from "./grant";

describe("parseGrantArgs", () => {
  it("reads a grant, in any case", () => {
    expect(parseGrantArgs(["ana@pinbox.example", "admin"])).toEqual({
      kind: "grant",
      email: "ana@pinbox.example",
      role: "ADMIN",
    });
    expect(parseGrantArgs(["ana@pinbox.example", "SUPPORT"])).toMatchObject({ role: "SUPPORT" });
  });

  it("reads --remove", () => {
    expect(parseGrantArgs(["ana@pinbox.example", "--remove"])).toEqual({
      kind: "remove",
      email: "ana@pinbox.example",
    });
  });

  it("refuses a bad role, a missing or extra argument and a non-email", () => {
    expect(parseGrantArgs(["ana@pinbox.example", "owner"])).toEqual({
      error: "Papel desconhecido: owner. Use ADMIN ou SUPPORT.",
    });
    expect(parseGrantArgs(["ana@pinbox.example"])).toEqual({ error: GRANT_USAGE });
    expect(parseGrantArgs([])).toEqual({ error: GRANT_USAGE });
    expect(parseGrantArgs(["ana@pinbox.example", "ADMIN", "x"])).toEqual({ error: GRANT_USAGE });
    expect(parseGrantArgs(["ana", "ADMIN"])).toEqual({ error: GRANT_USAGE });
  });
});
