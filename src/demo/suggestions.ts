// "Sugerir quadros" in the demo (PRD 0008 D211): three hand-written suggestions built from
// the made-up post-its, through the app's own checks, after a short "loading". Answers live
// in the visitor's demo state; "Restaurar demo" clears them. No AI, no server.

import {
  checkSuggestions,
  DISMISSED_NAME_DAYS,
  SUGGESTION_UNDO_MS,
  suggestionReason,
  type SuggestionActions,
  type SuggestionCard,
} from "@/lib/board-suggestions";
import { demoBoardActions, demoCreateBoard } from "./actions";
import { getState, getWorld, updateState, type DemoSuggestion } from "./store";
import { liveNote } from "./views";

/** About as long as a fast model takes (D211). */
export const DEMO_SUGGEST_MS = 1_500;

const notFound = { ok: false, reason: "not_found" } as const;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the AI would say about the demo's post-its, by the seed's thread ids. */
const TEMPLATES = [
  {
    name: "Renovação Northwind",
    goal: "Quero acompanhar a renovação da Northwind: a proposta para o Tomás, o upgrade do 1º tri e o aditivo do contrato.",
    about: "Proposta para o Tomás, pedido do 1º tri e aditivo",
    threads: ["seed000000000001", "seed00000000003f", "seed000000000044"],
  },
  {
    name: "Fischer Design",
    goal: "Quero acompanhar o trabalho com a Fischer Design: o orçamento da nova identidade visual e o NDA.",
    about: "Orçamento da identidade visual e NDA com a Lena",
    threads: ["seed000000000045", "seed000000000007"],
  },
  {
    name: "Financeiro da Acme",
    goal: "Quero acompanhar o que está em aberto com o financeiro da Acme: faturas e reembolsos.",
    about: "Faturas da Acme e reembolso de R$ 620",
    threads: ["seed000000000008", "seed000000000046"],
  },
];

const card = (s: DemoSuggestion): SuggestionCard => ({
  id: s.id,
  name: s.name,
  position: s.position,
  reason: suggestionReason(s.about, s.threads.length),
});

/** The suggestions the visitor would get now: open post-its only, minus boards they have. */
function makeBatch(now: Date): DemoSuggestion[] {
  const world = getWorld();
  const state = getState();
  const threadOf = new Map(world.threads.map((t) => [t.gmailThreadId, t.id]));
  const open = new Set(
    world.notes
      .map((note) => liveNote(note, state))
      .filter((note) => note.status === "OPEN" && note.category !== "SKIPPED")
      .map((note) => note.threadId),
  );
  const since = now.getTime() - DISMISSED_NAME_DAYS * 24 * 60 * 60_000;
  const dismissed = state.suggestions.filter(
    (s) => s.status === "DISMISSED" && new Date(s.answeredAt ?? 0).getTime() >= since,
  );
  const checked = checkSuggestions(
    TEMPLATES.map((t) => ({
      ...t,
      noteIds: t.threads.flatMap((id) => threadOf.get(id) ?? []),
    })),
    {
      inputIds: open,
      blockedNames: [...state.boards.map((b) => b.name), ...dismissed.map((s) => s.name)],
    },
  );
  return checked.map((s) => ({
    id: crypto.randomUUID(),
    position: s.position,
    name: s.name,
    goal: s.goal,
    about: s.about,
    threads: s.noteIds,
    status: "PENDING",
    createdAt: now.toISOString(),
    shownAt: null,
    answeredAt: null,
    undoneAt: null,
    boardId: null,
  }));
}

function setSuggestion(id: string, change: (s: DemoSuggestion) => DemoSuggestion) {
  updateState((state) => ({
    ...state,
    suggestions: state.suggestions.map((s) => (s.id === id ? change(s) : s)),
  }));
}

const pending = (id: string) =>
  getState().suggestions.find((s) => s.id === id && s.status === "PENDING");

export const demoSuggestionActions: SuggestionActions = {
  async request() {
    await wait(DEMO_SUGGEST_MS);
    // One batch per visit: the first request makes it, later ones show what's left.
    if (getState().suggestions.length === 0) {
      const batch = makeBatch(new Date());
      updateState((state) => ({ ...state, suggestions: batch }));
    }
    const cards = getState()
      .suggestions.filter((s) => s.status === "PENDING")
      .sort((a, b) => a.position - b.position)
      .map(card);
    return { state: "ready", batchId: "demo", cards };
  },
  // The demo answers at once; there is never a job to follow.
  poll: async () => ({ state: "failed" }),
  async seen(ids) {
    const at = new Date().toISOString();
    updateState((state) => ({
      ...state,
      suggestions: state.suggestions.map((s) =>
        ids.includes(s.id) && !s.shownAt ? { ...s, shownAt: at } : s,
      ),
    }));
  },
  async accept(id) {
    const suggestion = pending(id);
    if (!suggestion) return notFound;
    const created = await demoCreateBoard(suggestion.goal, {
      name: suggestion.name,
      pins: suggestion.threads,
    });
    if (!created.ok) return notFound;
    setSuggestion(id, (s) => ({
      ...s,
      status: "ACCEPTED",
      answeredAt: new Date().toISOString(),
      boardId: created.boardId,
    }));
    return { ok: true, boardId: created.boardId, name: suggestion.name };
  },
  async dismiss(id) {
    if (!pending(id)) return notFound;
    setSuggestion(id, (s) => ({ ...s, status: "DISMISSED", answeredAt: new Date().toISOString() }));
    return { ok: true };
  },
  async undo(id) {
    const now = Date.now();
    const suggestion = getState().suggestions.find(
      (s) =>
        s.id === id &&
        s.status === "ACCEPTED" &&
        !s.undoneAt &&
        now - new Date(s.answeredAt ?? 0).getTime() <= SUGGESTION_UNDO_MS,
    );
    if (!suggestion) return notFound;
    if (suggestion.boardId) await demoBoardActions.remove(suggestion.boardId);
    setSuggestion(id, (s) => ({
      ...s,
      status: "DISMISSED",
      undoneAt: new Date(now).toISOString(),
      boardId: null,
    }));
    return { ok: true };
  },
};
