// The demo's stand-ins for the server actions: same inputs, same results, same rules
// (src/server/notes/feedback.ts, calendar/hide.ts, boards/manage.ts, settings/update.ts),
// applied to the visitor's saved changes instead of the database.

import type { NoteCategory, RejectReason } from "@/generated/prisma/enums";
import type { NoteFeedbackActions, NudgeActions } from "@/components/board/BoardScreen";
import type { BoardActionHandlers } from "@/components/boards/BoardActions";
import type { ConnectionAction } from "@/components/settings/LlmConnectionSection";
import type { AgendaActions } from "@/components/agenda/AgendaScreen";
import { llmFieldMessage, type BoardCategory } from "@/lib/copy";
import { switchedOffCategories, switchesFrom } from "@/server/analysis/board-category";
import {
  cleanGoal,
  cleanName,
  goalError,
  nameError,
  nameFromGoal,
  PLACEHOLDER_BOARD_NAME,
} from "@/lib/custom-boards";
import { REJECT_REASONS } from "@/lib/reject";
import { settingsPatchSchema } from "@/lib/settings";
import type { ConnectionField, ConnectionResult } from "@/server/llm/connection";
import { getState, getWorld, updateState, type DemoBoard, type DemoState } from "./store";
import { liveCycle, liveNote, matchGoal } from "./views";
import type { DemoFeedback } from "./world";

/** How long "Desfazer" works, as on the server. */
const UNDO_WINDOW_MS = 10 * 60_000;
/** How long the demo "builds" a custom board. */
export const DEMO_BUILD_MS = 2_500;

const notFound = { ok: false, reason: "not_found" } as const;
/** A short pause, so buttons show their busy state as they do with a real server. */
const pause = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));

function newId(): string {
  return crypto.randomUUID();
}

function current(noteId: string) {
  const note = getWorld().notes.find((n) => n.id === noteId);
  return note ? liveNote(note, getState()) : null;
}

function addFeedback(
  state: DemoState,
  event: Omit<DemoFeedback, "id" | "at">,
): [DemoState, string] {
  const id = newId();
  const feedback = [...state.feedback, { ...event, id, at: new Date().toISOString() }];
  return [{ ...state, feedback }, id];
}

function setNote(
  state: DemoState,
  noteId: string,
  change: Partial<DemoState["notes"][string]>,
): DemoState {
  const note = liveNote(
    getWorld().notes.find((n) => n.id === noteId)!,
    state,
  );
  const next = { status: note.status, override: note.override, ...change };
  return { ...state, notes: { ...state.notes, [noteId]: next } };
}

/** A note click: changes the note and records the feedback, like the server's transaction. */
function noteClick(
  noteId: string,
  status: "DONE" | "REJECTED" | "OPEN",
  kind: DemoFeedback["kind"],
  category: NoteCategory,
  reasons: RejectReason[] = [],
): { ok: true; eventId: string } {
  const note = current(noteId)!;
  let eventId = "";
  updateState((state) => {
    const [next, id] = addFeedback(setNote(state, noteId, { status }), {
      threadId: note.threadId,
      kind,
      category,
      reasons,
    });
    eventId = id;
    return next;
  });
  return { ok: true, eventId };
}

export const demoNoteActions: NoteFeedbackActions & {
  moveToBoard: (
    noteId: string,
  ) => Promise<{ ok: true; eventId: string; offCategory?: BoardCategory } | typeof notFound>;
} = {
  async done(noteId) {
    await pause();
    const note = current(noteId);
    if (note?.status !== "OPEN" || note.category === "SKIPPED") return notFound;
    return noteClick(noteId, "DONE", "DONE", note.category);
  },
  async reject(noteId, reasons) {
    await pause();
    const unique = [...new Set(reasons)].filter((r) => REJECT_REASONS.includes(r));
    const note = current(noteId);
    if (!unique.length || note?.status !== "OPEN" || note.category === "SKIPPED") return notFound;
    return noteClick(noteId, "REJECTED", "REJECTED", note.category, unique);
  },
  async reopen(noteId) {
    await pause();
    const note = current(noteId);
    if (note?.status !== "DONE" || note.category === "SKIPPED") return notFound;
    return noteClick(noteId, "OPEN", "REOPENED", note.category);
  },
  async undo(eventId) {
    await pause();
    const event = getState().feedback.find((f) => f.id === eventId);
    if (!event || (event.kind !== "DONE" && event.kind !== "REJECTED")) return { ok: false };
    if (Date.now() - new Date(event.at).getTime() > UNDO_WINDOW_MS) return { ok: false };
    const note = getWorld().notes.find((n) => n.threadId === event.threadId)!;
    if (liveNote(note, getState()).status !== event.kind) return { ok: false };
    updateState((state) => ({
      ...setNote(state, note.id, { status: "OPEN" }),
      feedback: state.feedback.filter((f) => f.id !== eventId),
    }));
    return { ok: true };
  },
  /** "Deveria estar no quadro", on the skipped list. */
  async moveToBoard(noteId) {
    await pause();
    const note = current(noteId);
    if (note?.status !== "OPEN" || note.category !== "SKIPPED") return notFound;
    let eventId = "";
    updateState((state) => {
      const [next, id] = addFeedback(setNote(state, noteId, { override: "SHOULD_BE_ON_BOARD" }), {
        threadId: note.threadId,
        kind: "SHOULD_BE_ON_BOARD",
        category: "SKIPPED",
        reasons: [],
      });
      eventId = id;
      return next;
    });
    // As in the app: say so when the board hides it (its category is switched off).
    const category = current(noteId)?.category;
    const off = switchedOffCategories(switchesFrom(getState().settings));
    return category && (off as string[]).includes(category)
      ? { ok: true, eventId, offCategory: category as BoardCategory }
      : { ok: true, eventId };
  },
};

/** An open Aguardando post-it with an open cycle, as the server checks it (off-channel.ts). */
function openCycle(noteId: string) {
  const note = current(noteId);
  const seed = getWorld().cycles.find((c) => c.noteId === noteId);
  if (!note || !seed || note.status !== "OPEN" || note.category !== "AWAITING_REPLY") return null;
  const cycle = liveCycle(seed, note, getState());
  return cycle.outcome === "OPEN" ? cycle : null;
}

/**
 * "Cobrar" in the demo (PRD 0005 req. 41): the fixed text after a short pause, as if it were
 * being written; "Copiar e abrir no Gmail" copies and shows the snackbar, opening nothing.
 */
export const demoNudgeActions: NudgeActions = {
  async write(noteId) {
    await pause(900);
    const cycle = openCycle(noteId);
    return cycle ? { ok: true, text: cycle.nudgeText } : { ok: false };
  },
  async offChannel(noteId) {
    await pause();
    if (!openCycle(noteId)) return { ok: false };
    const nudgeId = newId();
    updateState((state) => ({
      ...state,
      nudges: [...state.nudges, { id: nudgeId, noteId, at: new Date().toISOString() }],
    }));
    return { ok: true, nudgeId, businessDays: getState().settings.followUpAfterBusinessDays };
  },
  async undoOffChannel(nudgeId) {
    await pause();
    const nudge = getState().nudges.find((n) => n.id === nudgeId);
    if (!nudge || Date.now() - new Date(nudge.at).getTime() > UNDO_WINDOW_MS) return { ok: false };
    updateState((state) => ({ ...state, nudges: state.nudges.filter((n) => n.id !== nudgeId) }));
    return { ok: true };
  },
  openTab() {
    // The demo's threads are in no one's Gmail.
  },
};

export const demoAgendaActions: AgendaActions = {
  async hide(eventId) {
    await pause();
    const event = getWorld().events.find((e) => e.id === eventId);
    if (!event || getState().hiddenEvents.includes(eventId)) return notFound;
    const note = current(event.noteId)!;
    let feedbackId = "";
    updateState((state) => {
      const [next, id] = addFeedback(state, {
        threadId: event.threadId,
        kind: "NOT_AN_EVENT",
        category: note.category,
        reasons: [],
        calendarEventId: eventId,
      });
      feedbackId = id;
      return { ...next, hiddenEvents: [...next.hiddenEvents, eventId] };
    });
    return { ok: true, feedbackId };
  },
  async undoHide(feedbackId) {
    await pause();
    const event = getState().feedback.find((f) => f.id === feedbackId);
    if (event?.kind !== "NOT_AN_EVENT" || !event.calendarEventId) return { ok: false };
    const eventId = event.calendarEventId;
    updateState((state) => ({
      ...state,
      hiddenEvents: state.hiddenEvents.filter((id) => id !== eventId),
      feedback: state.feedback.filter((f) => f.id !== feedbackId),
    }));
    return { ok: true };
  },
};

/** Settings autosave: the same checks as the server; the switches move notes by themselves. */
export async function demoSaveSettings(patch: unknown): Promise<{ ok: boolean }> {
  await pause(150);
  const parsed = settingsPatchSchema.safeParse(patch);
  if (!parsed.success) return { ok: false };
  updateState((state) => ({ ...state, settings: { ...state.settings, ...parsed.data } }));
  return { ok: true };
}

const KEY_REQUIRED = new Set(["ANTHROPIC", "OPENAI", "GEMINI", "AZURE_OPENAI"]);
const PROVIDERS = new Set([
  "ANTHROPIC",
  "OPENAI",
  "GEMINI",
  "AZURE_OPENAI",
  "OLLAMA",
  "OPENAI_COMPATIBLE",
]);

function readConnection(form: FormData) {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const provider = text("provider") ?? "";
  return {
    provider: PROVIDERS.has(provider) ? (provider as DemoState["connection"]["provider"]) : null,
    model: text("model"),
    baseUrl: text("baseUrl"),
    deployment: text("deployment"),
    apiKey: text("apiKey"),
  };
}

/** The server's field rules (llm/connection.ts); no request leaves the browser. */
function checkConnection(input: ReturnType<typeof readConnection>): ConnectionResult {
  const { provider } = input;
  if (!provider) return { ok: false, fieldErrors: { provider: llmFieldMessage.invalid } };
  const saved = getState().connection;
  const storedKey = saved.provider === provider && saved.apiKeyLast4 !== null;
  const errors: Partial<Record<ConnectionField, string>> = {};
  if (provider !== "AZURE_OPENAI" && !input.model) errors.model = llmFieldMessage.model;
  if ((provider === "AZURE_OPENAI" || provider === "OPENAI_COMPATIBLE") && !input.baseUrl) {
    errors.baseUrl = llmFieldMessage.baseUrl;
  }
  if (input.baseUrl && !/^https?:\/\/[^\s/]+/i.test(input.baseUrl)) {
    errors.baseUrl = llmFieldMessage.baseUrl;
  }
  if (provider === "AZURE_OPENAI" && !input.deployment) {
    errors.deployment = llmFieldMessage.deployment;
  }
  if (KEY_REQUIRED.has(provider) && !input.apiKey && !storedKey) {
    errors.apiKey = llmFieldMessage.apiKey;
  }
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, model: input.model ?? input.deployment ?? provider };
}

/** "Testar conexão": checks the fields only. The demo never calls an AI provider. */
export const demoTestConnection: ConnectionAction = async (form) => {
  await pause(900);
  return checkConnection(readConnection(form));
};

/** "Salvar conexão": keeps the fields and the key's last 4 characters, never the key. */
export const demoSaveConnection: ConnectionAction = async (form) => {
  await pause(900);
  const input = readConnection(form);
  const result = checkConnection(input);
  if (!result.ok || !input.provider) return result;
  const provider = input.provider;
  updateState((state) => {
    const sameProvider = state.connection.provider === provider;
    return {
      ...state,
      connection: {
        provider,
        model: provider === "AZURE_OPENAI" ? null : input.model,
        baseUrl: input.baseUrl,
        deployment: provider === "AZURE_OPENAI" ? input.deployment : null,
        apiKeyLast4: input.apiKey
          ? input.apiKey.slice(-4)
          : sameProvider
            ? state.connection.apiKeyLast4
            : null,
        status: "CONNECTED",
        lastErrorMessage: null,
      },
    };
  });
  return result;
};

function setBoard(boardId: string, change: (board: DemoBoard) => DemoBoard) {
  updateState((state) => ({
    ...state,
    boards: state.boards.map((b) => (b.id === boardId ? change(b) : b)),
  }));
}

const readyAt = () => new Date(Date.now() + DEMO_BUILD_MS).toISOString();

/**
 * "Montar quadro": the board starts BUILDING; finishBuilds() names and fills it. "Criar"
 * on a suggestion passes its name and threads, as the app does (PRD 0008 req. 19).
 */
export async function demoCreateBoard(
  goal: string,
  { name, pins = [] }: { name?: string; pins?: string[] } = {},
): Promise<{ ok: true; boardId: string } | { ok: false; error: string }> {
  await pause();
  const error = goalError(goal);
  if (error) return { ok: false, error };
  const board: DemoBoard = {
    id: newId(),
    name: name ? cleanName(name) : PLACEHOLDER_BOARD_NAME,
    goal: cleanGoal(goal),
    buildState: "BUILDING",
    readyAt: readyAt(),
    pins,
    ...(pins.length ? { confirmedPins: pins } : {}),
    createdAt: new Date().toISOString(),
  };
  updateState((state) => ({ ...state, boards: [...state.boards, board] }));
  return { ok: true, boardId: board.id };
}

/** The goal's first words, as the server's fallback, without a dangling "de" or "e". */
export function demoBoardName(goal: string): string {
  return nameFromGoal(goal).replace(/(\s+(a|as|o|os|de|da|das|do|dos|e|em|na|no|para|com))+$/i, "");
}

/** Boards whose build time has passed: named from the goal, pinned by matchGoal. */
export function finishBuilds(now = Date.now()) {
  const state = getState();
  const due = state.boards.filter(
    (b) => b.buildState === "BUILDING" && b.readyAt && new Date(b.readyAt).getTime() <= now,
  );
  if (!due.length) return;
  const world = getWorld();
  updateState((current) => ({
    ...current,
    boards: current.boards.map((b) =>
      due.some((d) => d.id === b.id)
        ? {
            ...b,
            name: b.name === PLACEHOLDER_BOARD_NAME ? demoBoardName(b.goal) : b.name,
            buildState: "READY",
            readyAt: null,
            pins: [...new Set([...(b.confirmedPins ?? []), ...matchGoal(world, b.goal)])],
          }
        : b,
    ),
  }));
}

export const demoBoardActions: Omit<BoardActionHandlers, "remove"> & {
  remove: (boardId: string) => Promise<{ ok: true } | typeof notFound>;
  retry: (boardId: string) => Promise<{ ok: boolean }>;
} = {
  async editGoal(boardId, goal) {
    await pause();
    const error = goalError(goal);
    if (error) return { ok: false, error };
    if (!getState().boards.some((b) => b.id === boardId)) return notFound;
    setBoard(boardId, (b) => ({
      ...b,
      goal: cleanGoal(goal),
      buildState: "BUILDING",
      readyAt: readyAt(),
    }));
    return { ok: true };
  },
  async rename(boardId, name) {
    await pause();
    const error = nameError(name);
    if (error) return { ok: false, error };
    if (!getState().boards.some((b) => b.id === boardId)) return notFound;
    setBoard(boardId, (b) => ({ ...b, name: cleanName(name) }));
    return { ok: true };
  },
  async remove(boardId) {
    await pause();
    if (!getState().boards.some((b) => b.id === boardId)) return notFound;
    updateState((state) => ({ ...state, boards: state.boards.filter((b) => b.id !== boardId) }));
    return { ok: true };
  },
  async retry(boardId) {
    await pause();
    const board = getState().boards.find((b) => b.id === boardId);
    if (board?.buildState !== "FAILED") return { ok: false };
    setBoard(boardId, (b) => ({ ...b, buildState: "BUILDING", readyAt: readyAt() }));
    return { ok: true };
  },
};
