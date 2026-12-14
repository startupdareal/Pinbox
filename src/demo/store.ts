// What a demo visitor changed, kept in this browser's localStorage (never sent anywhere).
// The mailbox itself is rebuilt from the seed on every visit (world.ts), with dates
// relative to now; this holds only the changes, by the seed's stable ids.

import { FEATURES, type FeatureName } from "@/lib/features";
import { DEMO_FREE_BASE, currentDemoBase } from "@/lib/routes";
import { useSyncExternalStore } from "react";
import type { BoardBuildState, NoteOverride, NoteStatus } from "@/generated/prisma/enums";
import type { SavedConnection } from "@/components/settings/LlmConnectionSection";
import { DEFAULT_SETTINGS, type SettingsView } from "@/lib/settings";
import { buildWorld, DEMO_TIME_ZONE, type DemoFeedback, type DemoWorld } from "./world";

export const DEMO_STORAGE_KEY = "pinbox-demo-v2";
/** /demo-free keeps its own changes, so each demo starts as it should (PRD 0010). */
export const DEMO_FREE_STORAGE_KEY = "pinbox-demo-free-v2";

/** True on /demo-free: the visitor's account has both features off until staff turn them on. */
export function inFreeDemo(): boolean {
  return currentDemoBase() === DEMO_FREE_BASE;
}

const storageKey = () => (inFreeDemo() ? DEMO_FREE_STORAGE_KEY : DEMO_STORAGE_KEY);

/**
 * The visitor's own account in /demo-free's admin ("Você"), so a switch there locks or
 * unlocks the app around it. A made-up id, like every demo account's.
 */
export const DEMO_VISITOR_ID = "0193d000-0000-4000-a000-00000000f0ce";

export type DemoBoard = {
  id: string;
  name: string;
  goal: string;
  buildState: BoardBuildState;
  /** When a BUILDING board is done (ISO): the demo "builds" for a few seconds. */
  readyAt: string | null;
  /** Thread ids. */
  pins: string[];
  /** Threads pinned by "Criar" on a suggestion: the build keeps them (PRD 0008 D200). */
  confirmedPins?: string[];
  createdAt: string;
};

/** A "Sugerir quadros" card in the demo (PRD 0008 D211): the same fields Stats reads. */
export type DemoSuggestion = {
  id: string;
  position: number;
  name: string;
  goal: string;
  about: string;
  /** Thread ids. */
  threads: string[];
  status: "PENDING" | "ACCEPTED" | "DISMISSED" | "EXPIRED";
  createdAt: string;
  shownAt: string | null;
  answeredAt: string | null;
  undoneAt: string | null;
  boardId: string | null;
};

export type DemoState = {
  version: 2;
  /** Notes the visitor resolved, rejected, reopened or moved, by note id. */
  notes: Record<string, { status: NoteStatus; override: NoteOverride }>;
  /** The visitor's clicks, for "Desfazer" and Stats. */
  feedback: DemoFeedback[];
  /** Agenda events marked "Não é um compromisso". */
  hiddenEvents: string[];
  /** "Já cobrei por outro canal" clicks on Aguardando post-its (PRD 0005 req. 41). */
  nudges: { id: string; noteId: string; at: string }[];
  boards: DemoBoard[];
  /** The visitor's board suggestions and answers (PRD 0008 D211). Older saves have none. */
  suggestions: DemoSuggestion[];
  /** Accounts deleted in the demo's admin area (/demo/admin/usuarios), by id. */
  deletedAccounts: string[];
  /**
   * "Funcionalidades" switched in the demo's admin (PRD 0010, D241), by account id: the
   * features turned off. An account not listed keeps its made-up default. Older saves
   * have none.
   */
  accountFeatures: Record<string, FeatureName[]>;
  settings: SettingsView;
  connection: SavedConnection;
};

let world: DemoWorld | null = null;

/** The made-up mailbox, built once per page load. */
export function getWorld(): DemoWorld {
  world ??= buildWorld(new Date());
  return world;
}

export function initialState(source: DemoWorld = getWorld()): DemoState {
  return {
    version: 2,
    notes: {},
    feedback: [],
    hiddenEvents: [],
    nudges: [],
    boards: [
      {
        ...source.board,
        buildState: "READY",
        readyAt: null,
        createdAt: source.builtAt.toISOString(),
      },
    ],
    suggestions: [],
    deletedAccounts: [],
    // /demo-free: both features off for the visitor; /demo: everything on (PRD 0010).
    accountFeatures: inFreeDemo() ? { [DEMO_VISITOR_ID]: [...FEATURES] } : {},
    settings: { ...DEFAULT_SETTINGS, timeZone: DEMO_TIME_ZONE },
    connection: {
      provider: "OLLAMA",
      model: "llama3.1",
      baseUrl: "http://localhost:11434",
      deployment: null,
      apiKeyLast4: null,
      status: "CONNECTED",
      lastErrorMessage: null,
    },
  };
}

function read(): DemoState {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) ?? "null") as DemoState | null;
    // Another version (or something else under the key): start over.
    if (saved?.version === 2 && Array.isArray(saved.boards)) {
      const fresh = initialState();
      return { ...fresh, ...saved, settings: { ...fresh.settings, ...saved.settings } };
    }
  } catch {
    // Storage blocked or bad JSON: the demo still works, just without keeping changes.
  }
  return initialState();
}

let state: DemoState | null = null;
const listeners = new Set<() => void>();

export function getState(): DemoState {
  state ??= read();
  return state;
}

function publish(next: DemoState) {
  state = next;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(next));
  } catch {
    // Full or blocked: keep the change for this visit only.
  }
  for (const listener of listeners) listener();
}

/** Applies one change and saves it. */
export function updateState(change: (current: DemoState) => DemoState) {
  publish(change(getState()));
}

/** "Restaurar demo": back to the seed, as on the first visit. */
export function resetState() {
  try {
    localStorage.removeItem(storageKey());
  } catch {
    // Nothing saved to remove.
  }
  publish(initialState());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed the demo: show the same.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== storageKey()) return;
    state = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The demo's state; re-renders on every change. Browser only (the demo never prerenders). */
export function useDemoState(): DemoState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** For tests: forget the cached world and state. */
export function resetForTests(now?: Date) {
  world = now ? buildWorld(now) : null;
  state = null;
}
