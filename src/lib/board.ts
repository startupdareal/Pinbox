// The board's filters, counts and search (PRD req. 24, 26, 27; task 6.1). Pure and
// browser-safe: the server loads the open notes once (server/queries/board.ts), and the
// page filters and searches them as the user types, with no round trip.

import type { ActionKind } from "@/generated/prisma/enums";
import { boardFilters, type BoardFilter } from "./copy";

/** One note on the board, as the page gets it. Dates are ISO strings (serializable). */
export type BoardNote = {
  id: string;
  threadId: string;
  category: Exclude<BoardFilter, "ALL">;
  actionKind: ActionKind | null;
  title: string;
  summary: string;
  task: string | null;
  /** YYYY-MM-DD. */
  dueDate: string | null;
  /** The thread's last message: sorts the board and gives the relative time. */
  sortAt: string;
  messageCount: number;
  /** The newest message from someone other than the user. */
  sender: { name: string | null; email: string; company: string | null };
  /** Names and addresses of everyone in the thread, for search. */
  people: string[];
  /** The gray fallback note after two invalid LLM answers (PRD req. 19). */
  failed: boolean;
};

// ─── The filter in the URL: /quadro?filtro=prazos ────────────────────────────

const FILTER_PARAMS: Record<BoardFilter, string> = {
  ALL: "todas",
  NEEDS_REPLY: "responder",
  NEEDS_ACTION: "acao",
  DEADLINE: "prazos",
  GOOD_TO_KNOW: "para-saber",
};

/** The active filter from `?filtro=`; anything unknown is All, the default (req. 24). */
export function filterFromParam(value: string | string[] | null | undefined): BoardFilter {
  const param = Array.isArray(value) ? value[0] : value;
  const match = boardFilters.find(({ id }) => FILTER_PARAMS[id] === param);
  return match?.id ?? "ALL";
}

/** The `?filtro=` value for a filter, or null for All (a clean /quadro). */
export function filterParam(filter: BoardFilter): string | null {
  return filter === "ALL" ? null : FILTER_PARAMS[filter];
}

/**
 * The board's URL for a filter and a reading window (D37, D52): `/quadro?filtro=prazos&dias=3`.
 * `days` null (the saved window) leaves `dias` out.
 */
export function boardUrl(filter: BoardFilter, days: number | null): string {
  const params = new URLSearchParams();
  const filtro = filterParam(filter);
  if (filtro) params.set("filtro", filtro);
  if (days !== null) params.set("dias", String(days));
  const query = params.toString();
  return query ? `/quadro?${query}` : "/quadro";
}

// ─── Counts, filter and search ──────────────────────────────────────────────

/** Notes per filter button. Search doesn't change them: they count the whole board (D23). */
export function filterCounts(notes: readonly BoardNote[]): Record<BoardFilter, number> {
  const counts: Record<BoardFilter, number> = {
    ALL: notes.length,
    NEEDS_REPLY: 0,
    NEEDS_ACTION: 0,
    DEADLINE: 0,
    GOOD_TO_KNOW: 0,
  };
  for (const note of notes) counts[note.category] += 1;
  return counts;
}

/** Lowercase, without accents and extra spaces: "Reunião" and "reuniao" match. */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every word of the query appears in the title, summary or a person's name (req. 27). */
export function matchesSearch(note: BoardNote, query: string): boolean {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearch(
    [note.title, note.summary, note.sender.name ?? "", note.sender.email, ...note.people].join(
      "\n",
    ),
  );
  return words.every((word) => haystack.includes(word));
}

const byNewest = (a: BoardNote, b: BoardNote) =>
  b.sortAt.localeCompare(a.sortAt) || b.id.localeCompare(a.id);

export type BoardView = {
  /** The notes to show, newest first (req. 26). */
  notes: BoardNote[];
  counts: Record<BoardFilter, number>;
  /** "Mostrando X de Y notas": Y is the active filter's count, X what the search leaves. */
  shown: number;
  total: number;
};

export function boardView(
  notes: readonly BoardNote[],
  filter: BoardFilter,
  query: string,
): BoardView {
  const counts = filterCounts(notes);
  const inFilter = filter === "ALL" ? notes : notes.filter((n) => n.category === filter);
  const shown = inFilter.filter((n) => matchesSearch(n, query)).sort(byNewest);
  return { notes: shown, counts, shown: shown.length, total: counts[filter] };
}
