"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { LlmConnectionStatus, LlmErrorKind, RejectReason } from "@/generated/prisma/enums";
import { awaitingCopy, nudgeDialogCopy, nudgedOffChannel } from "@/lib/awaiting-copy";
import { boardUrl, boardView, type BoardNote } from "@/lib/board";
import type { ReadWindowDays } from "@/lib/read-window";
import { boardState } from "@/lib/board-state";
import {
  actions as actionCopy,
  boardFilters,
  filterLabel,
  showingNotes,
  type BoardFilter,
  type BoardNoteCategory,
  pageTitle,
} from "@/lib/copy";
import { cx } from "@/lib/cx";
import { NO_CONTACT, type Contact, type FEATURE_LOCKED } from "@/lib/features";
import { formatLongDate } from "@/lib/format";
import { BUSY_POLL_MS, type SyncStatusData } from "@/lib/sync-status";
import { resolvedSnackbar } from "@/lib/time-saved";
import { isFeatureLocked, showNudgeLocked } from "../features/locked-toast";
import { CheckIcon, SearchIcon, ThumbsDownIcon } from "../icons";
import { SyncStatus } from "../sync/SyncStatus";
import { useToast } from "../ui/Toast";
import { Tooltip } from "../ui/Tooltip";
import { BoardNotice, EmptyBoard } from "./BoardNotice";
import { Note, noteButtonTone } from "./Note";
import { NudgeDialog, type NudgeTarget } from "./NudgeDialog";
import { ReadWindowSwitch } from "./ReadWindowSwitch";
import { RejectDialog } from "./RejectDialog";

export const boardCopy = {
  title: pageTitle.board,
  search: "Buscar resumos e pessoas",
  filters: "Filtrar notas",
  noMatch: (query: string) => `Nenhuma nota encontrada para “${query.trim()}”.`,
  noneInFilter: "Nenhuma nota nesta categoria agora.",
  noneResolved:
    "Nada resolvido ainda. Quando terminar um post-it, clique no botão de check para trazê-lo para cá.",
  notesHeading: "Notas",
  rejected: "Obrigado. O post-it saiu do quadro e foi para Rejeitados.",
  reopened: "O post-it voltou para o quadro.",
  saveFailed: "Não foi possível salvar. Tente de novo.",
  undoFailed: "Não foi possível desfazer.",
} as const;

type FeedbackResult = { ok: true; eventId: string } | { ok: false };

/** The note card's server actions (6.6; PRD 0002 req. 11–17), passed in by the page. */
export type NoteFeedbackActions = {
  done: (noteId: string) => Promise<FeedbackResult>;
  reject: (noteId: string, reasons: RejectReason[]) => Promise<FeedbackResult>;
  reopen: (noteId: string) => Promise<FeedbackResult>;
  undo: (eventId: string) => Promise<{ ok: boolean }>;
};

/** "Cobrar" on an Aguardando post-it (PRD 0005 req. 27), passed in by the page. */
export type NudgeActions = {
  /** `error`: the feature was turned off after the page loaded (PRD 0010 req. 12, 22). */
  write: (
    noteId: string,
  ) => Promise<{ ok: true; text: string } | { ok: false; error?: typeof FEATURE_LOCKED }>;
  offChannel: (
    noteId: string,
  ) => Promise<
    | { ok: true; nudgeId: string; businessDays: number }
    | { ok: false; error?: typeof FEATURE_LOCKED }
  >;
  undoOffChannel: (nudgeId: string) => Promise<{ ok: boolean }>;
  /** "Copiar e abrir no Gmail" opens this; the demo passes one that opens nothing (req. 41). */
  openTab?: (url: string) => void;
};

/** Where a note is after a click, before the server's answer: "GONE" is rejected. */
type LocalStatus = "OPEN" | "DONE" | "GONE";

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
  /** Types switched off in Settings › "O que vira post-it": their filter is hidden. */
  hiddenCategories?: readonly BoardNoteCategory[];
  /** The card buttons (check, thumbs-down, "Reabrir"). Without them, notes have none. */
  feedback?: NoteFeedbackActions;
  /** "Cobrar" on Aguardando post-its. Without it, they have no such button. */
  nudge?: NudgeActions;
  /** "Cobrança de resposta" is off: Aguardando post-its render locked (PRD 0010 req. 9). */
  nudgeLocked?: boolean;
  /** "Assine agora" and the support link (D236). */
  contact?: Contact;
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
  hiddenCategories = [],
  feedback,
  nudge,
  nudgeLocked = false,
  contact = NO_CONTACT,
  summary,
  skipped,
}: BoardScreenProps) {
  const filters = boardFilters.filter(
    ({ id }) => !(hiddenCategories as readonly string[]).includes(id),
  );
  const router = useRouter();
  const toast = useToast();
  // Notes the user just resolved, rejected or reopened, shown so before the server answers
  // (optimistic, as in 6.6), so every count updates at once.
  const [local, setLocal] = useState<ReadonlyMap<string, LocalStatus>>(() => new Map());
  const [rejecting, setRejecting] = useState<BoardNote | null>(null);
  const [nudging, setNudging] = useState<NudgeTarget | null>(null);
  // A dialog opened before the feature went off stays open; the server's FEATURE_LOCKED
  // closes it, says why and refreshes, so the cards lock (PRD 0010 req. 22).
  const nudgeWrite = nudge?.write;
  const supportEmail = contact.supportEmail;
  const write = useCallback(
    async (noteId: string) => {
      if (!nudgeWrite) return { ok: false } as const;
      const result = await nudgeWrite(noteId);
      if (isFeatureLocked(result)) {
        setNudging(null);
        showNudgeLocked(toast, supportEmail);
        router.refresh();
      }
      return result;
    },
    [nudgeWrite, toast, supportEmail, router, setNudging],
  );
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusIndex = useRef<number | null>(null);
  const [picked, setFilter] = useState<BoardFilter>(initialFilter);
  // A filter whose type was switched off (an old link, or another tab) shows everything.
  const filter = filters.some(({ id }) => id === picked) ? picked : "ALL";
  const [query, setQuery] = useState("");
  const searchId = useId();
  const at = new Date(now);
  const visible = applyLocal(notes, local);
  const view = boardView(visible, filter, query);
  const state = boardState({ sync, llm, waiting, notes: view.counts.ALL, hasSummary });

  // After a note leaves the list, focus the next note's first button (or the search
  // field), so keyboard users keep their place instead of landing at the top of the page.
  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-note-action]");
    const next = buttons?.length ? buttons[Math.min(index, buttons.length - 1)] : null;
    (next ?? searchRef.current)?.focus();
  }, [local]);

  const setNoteStatus = (noteId: string, status: LocalStatus | null) =>
    setLocal((current) => {
      const next = new Map(current);
      if (status) next.set(noteId, status);
      else next.delete(noteId);
      return next;
    });

  /** Runs one card action optimistically; null when it failed (and was put back). */
  async function run(
    note: BoardNote,
    status: LocalStatus,
    call: () => Promise<FeedbackResult>,
  ): Promise<string | null> {
    focusIndex.current = view.notes.findIndex((n) => n.id === note.id);
    setNoteStatus(note.id, status);
    let result: FeedbackResult;
    try {
      result = await call();
    } catch {
      result = { ok: false };
    }
    if (!result.ok) {
      setNoteStatus(note.id, null);
      toast.show({ message: boardCopy.saveFailed });
      return null;
    }
    router.refresh(); // the summary card's counts
    return result.eventId;
  }

  async function resolve(note: BoardNote) {
    if (!feedback) return;
    const eventId = await run(note, "DONE", () => feedback.done(note.id));
    if (!eventId) return;
    const undoAction = {
      label: actionCopy.undo,
      onClick: () => void undo(note.id, eventId, "DONE"),
    };
    // PRD 0005 req. 28: one line, no hourglass and no time saved.
    if (note.category === "AWAITING_REPLY") {
      toast.show({ message: awaitingCopy.closed, action: undoAction });
      return;
    }
    const snackbar = resolvedSnackbar(note.time);
    toast.show({
      message: snackbar.title,
      detail: snackbar.detail ?? undefined,
      icon: "hourglass",
      action: undoAction,
    });
  }

  /** "Já cobrei por outro canal" (PRD 0005 req. 15, 27). */
  async function nudgedElsewhere(noteId: string) {
    if (!nudge) return;
    let result: Awaited<ReturnType<NudgeActions["offChannel"]>>;
    try {
      result = await nudge.offChannel(noteId);
    } catch {
      result = { ok: false };
    }
    if (isFeatureLocked(result)) {
      showNudgeLocked(toast, contact.supportEmail);
      router.refresh();
      return;
    }
    if (!result.ok) {
      toast.show({ message: boardCopy.saveFailed });
      return;
    }
    const { nudgeId } = result;
    router.refresh(); // the post-it's date line, tag and count
    toast.show({
      message: nudgedOffChannel(result.businessDays),
      action: {
        label: actionCopy.undo,
        onClick: () => {
          nudge.undoOffChannel(nudgeId).then(
            ({ ok }) => (ok ? router.refresh() : toast.show({ message: boardCopy.undoFailed })),
            () => toast.show({ message: boardCopy.undoFailed }),
          );
        },
      },
    });
  }

  async function reject(note: BoardNote, reasons: RejectReason[]) {
    if (!feedback) return;
    setRejecting(null);
    const eventId = await run(note, "GONE", () => feedback.reject(note.id, reasons));
    if (!eventId) return;
    toast.show({
      message: boardCopy.rejected,
      action: { label: actionCopy.undo, onClick: () => void undo(note.id, eventId, "GONE") },
    });
  }

  async function reopen(note: BoardNote) {
    if (!feedback) return;
    const eventId = await run(note, "OPEN", () => feedback.reopen(note.id));
    if (eventId) toast.show({ message: boardCopy.reopened });
  }

  async function undo(noteId: string, eventId: string, after: LocalStatus) {
    if (!feedback) return;
    setNoteStatus(noteId, "OPEN");
    let ok = false;
    try {
      ok = (await feedback.undo(eventId)).ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      setNoteStatus(noteId, after);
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
              {filters.map(({ id, label }) => {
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
                    nudgeLocked={nudgeLocked ? contact : undefined}
                    onNudge={
                      nudge && note.awaiting
                        ? () =>
                            setNudging({
                              id: note.id,
                              title: note.title,
                              gmailUrl: note.awaiting!.gmailUrl,
                            })
                        : undefined
                    }
                    actions={
                      feedback && (
                        <NoteButtons
                          note={note}
                          onResolve={() => void resolve(note)}
                          onReject={() => setRejecting(note)}
                          onReopen={() => void reopen(note)}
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
            <p className="text-body-m">
              {filter === "RESOLVED"
                ? boardCopy.noneResolved
                : filter === "AWAITING_REPLY"
                  ? awaitingCopy.emptyFilter
                  : boardCopy.noneInFilter}
            </p>
          )}
        </>
      )}

      {feedback && (
        <RejectDialog
          note={rejecting}
          labels={
            rejecting?.category === "AWAITING_REPLY"
              ? { WRONG_CATEGORY: awaitingCopy.rejectReason }
              : undefined
          }
          onClose={() => setRejecting(null)}
          onSend={(noteId, reasons) => {
            const note = notes.find((n) => n.id === noteId);
            if (note) void reject(note, reasons);
          }}
        />
      )}

      {nudge && (
        <NudgeDialog
          note={nudging}
          onClose={() => setNudging(null)}
          write={write}
          openTab={nudge.openTab}
          onCopied={() => toast.show({ message: nudgeDialogCopy.copied })}
          onOffChannel={(noteId) => void nudgedElsewhere(noteId)}
        />
      )}

      {skipped}
    </div>
  );
}

/** The notes as the user last left them: local clicks win until the server catches up. */
function applyLocal(
  notes: readonly BoardNote[],
  local: ReadonlyMap<string, LocalStatus>,
): BoardNote[] {
  if (local.size === 0) return [...notes];
  return notes.flatMap((note) => {
    const status = local.get(note.id);
    if (!status) return [note];
    if (status === "GONE") return [];
    const resolved = status === "DONE";
    // An Aguardando post-it closed here shows "Encerrado por você" at once.
    const awaiting =
      note.awaiting && resolved
        ? { ...note.awaiting, state: null, outcome: "CLOSED_BY_USER" as const }
        : note.awaiting;
    return [{ ...note, resolved, awaiting }];
  });
}

const cardButton =
  "inline-flex size-11 items-center justify-center rounded-m text-black transition-colors duration-200 hover:bg-black hover:text-white";

/** Check and thumbs-down on an open note, "Reabrir" on a resolved one (req. 11, 13). */
function NoteButtons({
  note,
  onResolve,
  onReject,
  onReopen,
}: {
  note: BoardNote;
  onResolve: () => void;
  onReject: () => void;
  onReopen: () => void;
}) {
  const tone = noteButtonTone(note.category);
  const awaiting = note.category === "AWAITING_REPLY";
  if (note.resolved) {
    return (
      <button
        type="button"
        data-note-action
        onClick={onReopen}
        className={cx(
          "h-11 rounded-m px-4 text-button-s transition-colors duration-200 hover:bg-black hover:text-white",
          tone,
        )}
      >
        {actionCopy.reopen}
      </button>
    );
  }
  return (
    <>
      <Tooltip label={awaiting ? awaitingCopy.resolve : actionCopy.resolveTooltip}>
        <button
          type="button"
          data-note-action
          aria-label={awaiting ? awaitingCopy.resolve : actionCopy.resolve}
          onClick={onResolve}
          className={cx(cardButton, tone)}
        >
          <CheckIcon />
        </button>
      </Tooltip>
      <Tooltip label={actionCopy.reject}>
        <button
          type="button"
          aria-label={actionCopy.reject}
          aria-haspopup="dialog"
          onClick={onReject}
          className={cx(cardButton, tone)}
        >
          <ThumbsDownIcon />
        </button>
      </Tooltip>
    </>
  );
}
