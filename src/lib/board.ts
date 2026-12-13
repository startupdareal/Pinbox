// The board's filters, counts and search (PRD req. 24, 26, 27; task 6.1). Pure and
// browser-safe: the server loads the open and resolved notes once
// (server/queries/board.ts), and the page filters and searches them as the user types,
// with no round trip. "Todas" and the category filters show open notes; "Resolvidos"
// the resolved ones (PRD 0002 req. 13).

import type { ActionKind, FollowUpOutcome } from "@/generated/prisma/enums";
import type { AwaitingState } from "./awaiting";
import { boardFilters, type BoardFilter, type BoardNoteCategory } from "./copy";
import { routes } from "./routes";
import type { NoteTime } from "./time-saved";

/**
 * An "Aguardando resposta" post-it's cycle (PRD 0005 req. 2, 11, 25). The state is worked
 * out on the server when the page loads; null once resolved (the outcome names the tag).
 */
export type BoardAwaiting = {
  state: AwaitingState | null;
  outcome: FollowUpOutcome;
  sentAt: string;
  lastNudgeAt: string | null;
  dueAt: string;
  bouncedAt: string | null;
  autoReplyAt: string | null;
  waitFor: string;
  recipient: { name: string | null; email: string; company: string | null };
  nudgesInThread: number;
  nudgesOffChannel: number;
  /** "Copiar e abrir no Gmail" (D91): the connected account's link to the thread. */
  gmailUrl: string;
};

/** One note on the board, as the page gets it. Dates are ISO strings (serializable). */
export type BoardNote = {
  id: string;
  threadId: string;
  category: BoardNoteCategory;
  /** Marked done: shown under "Resolvidos" only. */
  resolved: boolean;
  /** For the time-saved snackbar: the note's ledger entries added up (PRD 0004 req. 13, D85). */
  time: NoteTime;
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
  /** Only on `AWAITING_REPLY` notes. */
  awaiting?: BoardAwaiting | null;
};

/** PRD 0005 req. 26: "Todas" shows a waiting post-it only once it's Hora de cobrar or bounced. */
export function inAll(note: BoardNote): boolean {
  if (note.category !== "AWAITING_REPLY") return true;
  return note.awaiting?.state === "DUE" || note.awaiting?.state === "UNDELIVERED";
}

/** "No seu quadro" (PRD 0005 req. 26): what "Todas" shows. */
export function onBoardCount(notes: readonly BoardNote[]): number {
  return filterCounts(notes).ALL;
}

// ─── The filter in the URL: /quadro?filtro=prazos ────────────────────────────

const FILTER_PARAMS: Record<BoardFilter, string> = {
  ALL: "todas",
  NEEDS_REPLY: "responder",
  NEEDS_ACTION: "acao",
  DEADLINE: "prazos",
  GOOD_TO_KNOW: "para-saber",
  AWAITING_REPLY: "aguardando",
  RESOLVED: "resolvidos",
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
  return query ? `${routes.board}?${query}` : routes.board;
}

// ─── Counts, filter and search ──────────────────────────────────────────────

/** Notes per filter button. Search doesn't change them: they count the whole board (D23). */
export function filterCounts(notes: readonly BoardNote[]): Record<BoardFilter, number> {
  const counts: Record<BoardFilter, number> = {
    ALL: 0,
    NEEDS_REPLY: 0,
    NEEDS_ACTION: 0,
    DEADLINE: 0,
    GOOD_TO_KNOW: 0,
    AWAITING_REPLY: 0,
    RESOLVED: 0,
  };
  for (const note of notes) {
    if (note.resolved) {
      counts.RESOLVED += 1;
    } else {
      if (inAll(note)) counts.ALL += 1;
      counts[note.category] += 1;
    }
  }
  return counts;
}

function inFilter(note: BoardNote, filter: BoardFilter): boolean {
  if (filter === "RESOLVED") return note.resolved;
  if (note.resolved) return false;
  return filter === "ALL" ? inAll(note) : note.category === filter;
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
  const shown = notes.filter((n) => inFilter(n, filter) && matchesSearch(n, query)).sort(byNewest);
  return { notes: shown, counts, shown: shown.length, total: counts[filter] };
}
