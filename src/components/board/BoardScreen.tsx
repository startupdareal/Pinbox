"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { LlmConnectionStatus, LlmErrorKind } from "@/generated/prisma/enums";
import { boardUrl, boardView, type BoardNote } from "@/lib/board";
import type { ReadWindowDays } from "@/lib/read-window";
import { boardState } from "@/lib/board-state";
import {
  actions as actionCopy,
  boardFilters,
  filterLabel,
  showingNotes,
  type BoardFilter,
  pageTitle,
} from "@/lib/copy";
import { cx } from "@/lib/cx";
import { formatLongDate } from "@/lib/format";
import { BUSY_POLL_MS, type SyncStatusData } from "@/lib/sync-status";
import { SearchIcon } from "../icons";
import { SyncStatus } from "../sync/SyncStatus";
import { Menu } from "../ui/Menu";
import { useToast } from "../ui/Toast";
import { BoardNotice, EmptyBoard } from "./BoardNotice";
import { Note } from "./Note";
import { ReadWindowSwitch } from "./ReadWindowSwitch";

export const boardCopy = {
  title: pageTitle.board,
  search: "Buscar resumos e pessoas",
  filters: "Filtrar notas",
  noMatch: (query: string) => `Nenhuma nota encontrada para “${query.trim()}”.`,
  noneInFilter: "Nenhuma nota nesta categoria agora.",
  notesHeading: "Notas",
  movedToSkipped: "Movido para Ignorados.",
  markedDone: "Marcado como concluído.",
  saveFailed: "Não foi possível salvar. Tente de novo.",
  undoFailed: "Não foi possível desfazer.",
} as const;

type FeedbackResult = { ok: true; eventId: string } | { ok: false };

/** The "⋯" menu's server actions (6.6), passed in by the page. */
export type NoteFeedbackActions = {
  notImportant: (noteId: string) => Promise<FeedbackResult>;
  done: (noteId: string) => Promise<FeedbackResult>;
  undo: (eventId: string) => Promise<{ ok: boolean }>;
};

export type BoardScreenProps = {
  notes: BoardNote[];
  sync: SyncStatusData;
  timeZone: string;
  tilt: boolean;
  /** ISO time the page was made on the server. */
  now: string;
  /** From `?filtro=` (lib/board.ts). */
  initialFilter: BoardFilter;
  /** The AI connection and the threads waiting for it (6.5). */
  llm: { status: LlmConnectionStatus; lastError: LlmErrorKind | null };
  waiting: number;
  /** Whether a daily summary exists yet. */
  hasSummary: boolean;
  /** The window shown (`?dias=` or the saved one) and the saved one (PRD 0002 req. 7). */
  readWindow?: { active: ReadWindowDays; saved: ReadWindowDays };
  /** The "⋯" menu on each note (6.6). Without it, notes have no menu. */
  feedback?: NoteFeedbackActions;
  /** Slots for 6.4–6.7: the daily summary card and the skipped strip. */
  summary?: React.ReactNode;
  skipped?: React.ReactNode;
};

/**
 * The Board screen (PRD req. 22–27; task 6.3), as on the design: date heading and title,
 * sync status and search in the header, filter buttons with counts, "Mostrando X de Y
 * notas" and the grid of notes. Filtering and search run here, as the user types (D23);
 * the filter is kept in the URL without a server round trip.
 */
export function BoardScreen({
  notes,
  sync,
  timeZone,
  tilt,
  now,
  initialFilter,
  llm,
  waiting,
  hasSummary,
  readWindow,
  feedback,
  summary,
  skipped,
}: BoardScreenProps) {
  const router = useRouter();
  const toast = useToast();
  // Notes the user just moved off the board, hidden before the server answers.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusIndex = useRef<number | null>(null);
  const [filter, setFilter] = useState<BoardFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const at = new Date(now);
  const visible = hidden.size ? notes.filter((n) => !hidden.has(n.id)) : notes;
  const view = boardView(visible, filter, query);
  const state = boardState({ sync, llm, waiting, notes: visible.length, hasSummary });

  // After a note leaves, focus the next note's menu (or the search field), so keyboard
  // users keep their place instead of landing at the top of the page.
  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const triggers = listRef.current?.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]');
    const next = triggers?.length ? triggers[Math.min(index, triggers.length - 1)] : null;
    (next ?? searchRef.current)?.focus();
  }, [hidden]);

  const setNoteHidden = (noteId: string, hide: boolean) =>
    setHidden((current) => {
      const next = new Set(current);
      if (hide) next.add(noteId);
      else next.delete(noteId);
      return next;
    });

  async function act(note: BoardNote, kind: "notImportant" | "done") {
    if (!feedback) return;
    focusIndex.current = view.notes.findIndex((n) => n.id === note.id);
    setNoteHidden(note.id, true);
    let result: FeedbackResult;
    try {
      result = await feedback[kind](note.id);
    } catch {
      result = { ok: false };
    }
    if (!result.ok) {
      setNoteHidden(note.id, false);
      toast.show({ message: boardCopy.saveFailed });
      return;
    }
    const { eventId } = result;
    router.refresh(); // the summary card's counts
    toast.show({
      message: kind === "done" ? boardCopy.markedDone : boardCopy.movedToSkipped,
      action: { label: actionCopy.undo, onClick: () => void undo(note.id, eventId) },
    });
  }

  async function undo(noteId: string, eventId: string) {
    if (!feedback) return;
    setNoteHidden(noteId, false);
    let ok = false;
    try {
      ok = (await feedback.undo(eventId)).ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      setNoteHidden(noteId, true);
      toast.show({ message: boardCopy.undoFailed });
      return;
    }
    router.refresh();
  }

  // D18: while the import or the analysis runs, fetch the board again every 5 s so new
  // notes appear. Each refresh brings new props, so this stops once nothing is running.
  useEffect(() => {
    if (!state.live) return;
    const timer = setInterval(() => router.refresh(), BUSY_POLL_MS);
    return () => clearInterval(timer);
  }, [state.live, router]);

  // `?dias=` only when the board shows another window than the saved one (D37).
  const daysParam = readWindow && readWindow.active !== readWindow.saved ? readWindow.active : null;

  function pick(next: BoardFilter) {
    setFilter(next);
    // Next.js keeps useSearchParams in step with the native History API.
    window.history.replaceState(null, "", boardUrl(next, daysParam));
  }

  function pickWindow(days: ReadWindowDays) {
    if (!readWindow) return;
    // Another window means other notes: the server loads them.
    router.push(boardUrl(filter, days === readWindow.saved ? null : days), { scroll: false });
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-body-s font-medium">{formatLongDate(at, timeZone)}</p>
          <h1 className="text-heading-h4">{boardCopy.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <SyncStatus initial={sync} variant="chip" />
          <div className="relative w-80 max-w-full">
            <label htmlFor={searchId} className="sr-only">
              {boardCopy.search}
            </label>
            <input
              ref={searchRef}
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={boardCopy.search}
              className="h-12 w-full rounded-m bg-gray-400 pr-12 pl-4 text-body-s placeholder:text-black/70"
            />
            <SearchIcon className="pointer-events-none absolute top-3.5 right-4" />
          </div>
        </div>
      </header>

      {readWindow && (
        <ReadWindowSwitch
          active={readWindow.active}
          saved={readWindow.saved}
          onChange={pickWindow}
        />
      )}

      {state.showSummary && summary}

      {state.notice && <BoardNotice notice={state.notice} alone={visible.length === 0} />}
      {state.empty && <EmptyBoard />}

      {visible.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div role="group" aria-label={boardCopy.filters} className="flex flex-wrap gap-2">
              {boardFilters.map(({ id, label }) => {
                const on = id === filter;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pick(id)}
                    className={cx(
                      "h-11 rounded-m px-4 text-button-m transition-colors duration-200",
                      on ? "bg-black text-white" : "bg-gray-400 text-black hover:bg-gray-500",
                    )}
                  >
                    {filterLabel(label, view.counts[id])}
                  </button>
                );
              })}
            </div>
            <p role="status" className="text-body-s font-medium">
              {showingNotes(view.shown, view.total)}
            </p>
          </div>

          {/* The notes are h3, as in the design: this keeps the outline in order. */}
          <h2 className="sr-only">{boardCopy.notesHeading}</h2>
          {view.notes.length > 0 ? (
            <ul
              ref={listRef}
              className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-6 gap-y-8 p-1"
            >
              {view.notes.map((note) => (
                <li key={note.id} className="flex flex-col *:grow">
                  <Note
                    note={note}
                    now={at}
                    timeZone={timeZone}
                    tilt={tilt}
                    menu={
                      feedback && (
                        <Menu
                          label={`${actionCopy.moreActions}: ${note.title}`}
                          items={[
                            {
                              label: actionCopy.notImportant,
                              onSelect: () => void act(note, "notImportant"),
                            },
                            { label: actionCopy.done, onSelect: () => void act(note, "done") },
                          ]}
                        />
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          ) : view.total > 0 ? (
            <p className="text-body-m">{boardCopy.noMatch(query)}</p>
          ) : (
            <p className="text-body-m">{boardCopy.noneInFilter}</p>
          )}
        </>
      )}

      {skipped}
    </div>
  );
}
