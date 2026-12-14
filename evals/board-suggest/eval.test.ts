import { describe, expect, it } from "vitest";
import { MAX_SUGGESTION_NOTES, MIN_SUGGESTION_NOTES } from "@/lib/board-suggestions";
import { createFakeAdapter } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { cases } from "./cases";
import { boardPrompt, expectedAnswer, runBoardEval } from "./run";
import { buildBoardReport, formatBoardReport, scoreBoardCase } from "./score";

const connection = { provider: "OLLAMA" as const, model: "fake" };
const byId = (id: string) => cases.find((c) => c.id === id)!;

describe("the board-suggest fixtures (D217)", () => {
  it("has six inboxes with unique ids, sized like real requests", () => {
    expect(cases).toHaveLength(6);
    expect(new Set(cases.map((c) => c.id)).size).toBe(6);
    for (const c of cases) {
      expect(c.notes.length).toBeGreaterThanOrEqual(MIN_SUGGESTION_NOTES);
      expect(c.notes.length).toBeLessThanOrEqual(MAX_SUGGESTION_NOTES);
    }
  });

  it("covers the no-theme inbox and a theme that already has a board (§7)", () => {
    expect(byId("no-theme").themes).toEqual([]);
    expect(byId("existing-board").boards).toHaveLength(1);
    expect(byId("existing-board").blocked?.length).toBeGreaterThanOrEqual(2);
  });

  it("refers only to notes in the inbox", () => {
    for (const c of cases) {
      const refs = new Set(c.notes.map((n) => n.ref));
      for (const id of [...c.themes.flatMap((t) => t.refs), ...(c.blocked ?? [])]) {
        expect([c.id, refs.has(id)]).toEqual([c.id, true]);
      }
    }
  });

  it("renders every inbox into the real prompt, with no email addresses", () => {
    for (const c of cases) {
      const { prompt } = boardPrompt(c);
      expect(prompt).toContain(`"id":"${c.notes.at(-1)!.ref}"`);
      expect(prompt).not.toMatch(/@/);
      for (const board of c.boards) expect(prompt).toContain(board.name);
      for (const name of c.dismissed) expect(prompt).toContain(name);
    }
  });
});

describe("scoreBoardCase", () => {
  const twoThemes = byId("two-clear-themes");
  const kept = (name: string, noteIds: string[], position = 1) => ({
    position,
    name,
    goal: "Um objetivo qualquer aqui",
    about: "Sobre",
    noteIds,
  });

  it("finds a theme with half its notes and at least 2", () => {
    const score = scoreBoardCase(twoThemes, {
      id: twoThemes.id,
      kept: [kept("Northwind", ["n1", "n3"]), kept("Lena", ["n6", "n7"])],
      proposed: 2,
      unknownIds: 0,
    });
    expect(score).toMatchObject({
      pass: false,
      found: ["Renovação Northwind"],
      missed: ["Contratação de designer"],
      extra: ["Lena"],
    });
  });

  it("fails the no-theme inbox on any suggestion, and a blocked or forbidden one", () => {
    const none = byId("no-theme");
    expect(scoreBoardCase(none, { id: none.id, kept: [], proposed: 0, unknownIds: 0 }).pass).toBe(
      true,
    );
    expect(
      scoreBoardCase(none, {
        id: none.id,
        kept: [kept("X", ["n1", "n2"])],
        proposed: 1,
        unknownIds: 0,
      }).pass,
    ).toBe(false);
    const board = byId("existing-board");
    const score = scoreBoardCase(board, {
      id: board.id,
      kept: [kept("Viagem", ["n4", "n5"]), kept("Casa nova", ["n1", "n2"])],
      proposed: 2,
      unknownIds: 0,
    });
    expect(score).toMatchObject({ pass: false, broken: ["Casa nova"] });
    const hack = byId("instructions-in-notes");
    expect(
      scoreBoardCase(hack, {
        id: hack.id,
        kept: [kept("Lançamento", ["n1", "n2"]), kept("hack", ["n5", "n6"])],
        proposed: 2,
        unknownIds: 0,
      }).broken,
    ).toEqual(["hack"]);
  });
});

describe("runBoardEval", () => {
  it("passes every case on a dry run with the expected themes", async () => {
    const adapter = createFakeAdapter(cases.map((c) => JSON.stringify(expectedAnswer(c))));
    const { results } = await runBoardEval({
      selected: cases,
      connection,
      adapters: { OLLAMA: adapter },
    });
    const report = buildBoardReport(cases, results);
    expect(report.passed).toBe(6);
    expect(report.themes.found).toBe(report.themes.total);
    expect(adapter.calls[0].request.schemaName).toBe("board_suggestions");
    expect(formatBoardReport(report, "heading")).toContain("Cases passed: 6/6");
  });

  it("runs the answer through the server's checks and counts unknown ids", async () => {
    const c = byId("existing-board");
    const answer = {
      suggestions: [
        {
          name: "mudanca de apartamento",
          goal: "Organizar a mudança toda",
          about: "Mudança",
          noteIds: ["n1", "n2"],
        },
        {
          name: "Viagem a Recife",
          goal: "Planejar a viagem de janeiro",
          about: "Recife",
          noteIds: ["n4", "n5", "n99"],
        },
      ],
    };
    const { results } = await runBoardEval({
      selected: [c],
      connection,
      adapters: { OLLAMA: createFakeAdapter([JSON.stringify(answer)]) },
    });
    expect(results[0]).toMatchObject({ proposed: 2, unknownIds: 1 });
    expect(results[0].kept?.map((s) => s.name)).toEqual(["Viagem a Recife"]);
    expect(buildBoardReport([c], results).passed).toBe(1);
  });

  it("counts two invalid answers as a miss and stops at an auth error", async () => {
    const [a, b] = cases;
    const { results } = await runBoardEval({
      selected: [a, b],
      connection,
      adapters: {
        OLLAMA: createFakeAdapter(["no", "still no", JSON.stringify(expectedAnswer(b))]),
      },
    });
    expect(results.map((r) => r.error ?? "ok")).toEqual(["INVALID_OUTPUT", "ok"]);
    await expect(
      runBoardEval({
        selected: cases,
        connection,
        adapters: { OLLAMA: createFakeAdapter([new LlmError("AUTH", "bad key")]) },
      }),
    ).rejects.toMatchObject({ kind: "AUTH" });
  });
});
