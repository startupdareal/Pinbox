import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoBoardActions, demoNoteActions, finishBuilds, DEMO_BUILD_MS } from "./actions";
import { getState, getWorld, resetForTests, updateState } from "./store";
import { demoSuggestionActions as actions } from "./suggestions";
import { demoSuggestionStats } from "./views";

const NOW = new Date("2026-12-11T15:00:00Z");

/** The demo pauses like a server; run its timers out. */
async function run<T>(promise: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return promise;
}

const threadId = (gmailThreadId: string) =>
  getWorld().threads.find((t) => t.gmailThreadId === gmailThreadId)!.id;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  resetForTests(NOW);
});
afterEach(() => vi.useRealTimers());

describe("demo suggestions (PRD 0008 D211)", () => {
  it("answers after about 1.5 s with three cards, biggest first", async () => {
    const start = actions.request();
    await vi.advanceTimersByTimeAsync(1_499);
    expect(getState().suggestions).toEqual([]);
    const result = await run(start);
    expect(result).toMatchObject({ state: "ready" });
    const cards = result.state === "ready" ? result.cards : [];
    expect(cards.map((c) => [c.position, c.name, c.reason])).toEqual([
      [1, "Renovação Northwind", "Proposta para o Tomás, pedido do 1º tri e aditivo: 3 post-its"],
      [2, "Fischer Design", "Orçamento da identidade visual e NDA com a Lena: 2 post-its"],
      [3, "Financeiro da Acme", "Faturas da Acme e reembolso de R$ 620: 2 post-its"],
    ]);
  });

  it("runs the app's checks: a board's name, or resolved post-its, drop a suggestion", async () => {
    updateState((state) => ({
      ...state,
      boards: [
        ...state.boards,
        { ...state.boards[0], id: "b-fischer", name: "fischer design", pins: [] },
      ],
    }));
    const acme = getWorld().notes.find((n) => n.threadId === threadId("seed000000000046"))!;
    await run(demoNoteActions.done(acme.id));
    const result = await run(actions.request());
    expect(result.state === "ready" && result.cards.map((c) => c.name)).toEqual([
      "Renovação Northwind",
    ]);
  });

  it("Criar makes a board with the name and threads, kept through the build", async () => {
    const result = await run(actions.request());
    const [northwind] = result.state === "ready" ? result.cards : [];
    await run(actions.seen([northwind.id]));
    const accepted = await run(actions.accept(northwind.id));
    expect(accepted).toMatchObject({ ok: true, name: "Renovação Northwind" });
    const board = getState().boards.find((b) => accepted.ok && b.id === accepted.boardId)!;
    expect(board).toMatchObject({ name: "Renovação Northwind", buildState: "BUILDING" });
    const threads = ["seed000000000001", "seed00000000003f", "seed000000000044"].map(threadId);
    expect(board.pins).toEqual(threads);

    finishBuilds(Date.now() + DEMO_BUILD_MS);
    const built = getState().boards.find((b) => b.id === board.id)!;
    expect(built).toMatchObject({ name: "Renovação Northwind", buildState: "READY" });
    expect(built.pins).toEqual(expect.arrayContaining(threads));
    expect(getState().suggestions[0]).toMatchObject({
      status: "ACCEPTED",
      boardId: board.id,
      shownAt: new Date(NOW.getTime() + 1_500).toISOString(),
    });
    // Answered once.
    expect(await run(actions.accept(northwind.id))).toEqual({ ok: false, reason: "not_found" });
  });

  it("Desfazer within 10 minutes deletes the board and counts as Agora não", async () => {
    const result = await run(actions.request());
    const [northwind] = result.state === "ready" ? result.cards : [];
    const accepted = await run(actions.accept(northwind.id));
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(await run(actions.undo(northwind.id))).toEqual({ ok: true });
    expect(getState().boards.some((b) => accepted.ok && b.id === accepted.boardId)).toBe(false);
    expect(getState().suggestions[0]).toMatchObject({ status: "DISMISSED", boardId: null });
    expect(getState().suggestions[0].undoneAt).not.toBeNull();
    expect(await run(actions.undo(northwind.id))).toEqual({ ok: false, reason: "not_found" });
  });

  it("Desfazer fails after 10 minutes", async () => {
    const result = await run(actions.request());
    const [northwind] = result.state === "ready" ? result.cards : [];
    await run(actions.accept(northwind.id));
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1_000);
    expect(await run(actions.undo(northwind.id))).toEqual({ ok: false, reason: "not_found" });
  });

  it("shows only what's left, then the empty state once all three are answered", async () => {
    let result = await run(actions.request());
    const [a, b, c] = result.state === "ready" ? result.cards : [];
    await run(actions.dismiss(a.id));
    result = await run(actions.request());
    expect(result.state === "ready" && result.cards.map((x) => x.id)).toEqual([b.id, c.id]);
    await run(actions.dismiss(b.id));
    await run(actions.accept(c.id));
    result = await run(actions.request());
    expect(result).toEqual({ state: "ready", batchId: "demo", cards: [] });
    // Agora não has no undo.
    expect(await run(actions.undo(a.id))).toEqual({ ok: false, reason: "not_found" });
  });

  it("removes a board deleted from its page without touching the suggestion", async () => {
    const result = await run(actions.request());
    const [northwind] = result.state === "ready" ? result.cards : [];
    const accepted = await run(actions.accept(northwind.id));
    if (accepted.ok) await run(demoBoardActions.remove(accepted.boardId));
    expect(getState().suggestions[0].status).toBe("ACCEPTED");
  });
});

describe("the demo's Stats section (PRD 0008 req. 27–29, D211)", () => {
  const TZ = "America/Sao_Paulo";
  const WEEK = { from: "2026-12-05", to: "2026-12-11" };
  const stats = () => demoSuggestionStats(getState(), WEEK, TZ, new Date());

  it("starts with the two older made-up suggestions", () => {
    expect(stats()).toMatchObject({
      accepted: 1,
      dismissed: 1,
      unanswered: 0,
      inUse: 0,
      shown: 2,
      acceptanceRate: 0.5,
    });
    expect(stats().recent.map((r) => [r.day, r.name, r.answer])).toEqual([
      ["2026-12-06", "Viagem a Lisboa", "ACCEPTED"],
      ["2026-12-05", "Contratação de designer", "DISMISSED"],
    ]);
    // Out of a 3-day period.
    expect(
      demoSuggestionStats(getState(), { from: "2026-12-09", to: "2026-12-11" }, TZ, new Date()),
    ).toMatchObject({ shown: 0, acceptanceRate: null });
  });

  it("adds the visitor's answers: Criar, Desfazer, Agora não and the unanswered", async () => {
    const result = await run(actions.request());
    const cards = result.state === "ready" ? result.cards : [];
    await actions.seen(cards.map((c) => c.id));
    await run(actions.accept(cards[0].id));
    await run(actions.accept(cards[1].id));
    await run(actions.undo(cards[1].id));
    expect(stats()).toMatchObject({
      accepted: 2,
      dismissed: 2,
      unanswered: 1,
      inUse: 1,
      shown: 5,
      answered: 4,
    });
    expect(stats().recent.map((r) => [r.name, r.answer])).toEqual([
      ["Renovação Northwind", "ACCEPTED"],
      ["Fischer Design", "DISMISSED"],
      ["Financeiro da Acme", "UNANSWERED"],
      ["Viagem a Lisboa", "ACCEPTED"],
      ["Contratação de designer", "DISMISSED"],
    ]);
    // A board the visitor deleted is no longer in use.
    const boardId = getState().suggestions.find((s) => s.status === "ACCEPTED")!.boardId!;
    await run(demoBoardActions.remove(boardId));
    expect(stats()).toMatchObject({ accepted: 2, inUse: 0 });
  });
});
