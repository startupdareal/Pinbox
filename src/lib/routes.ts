// URL paths of the signed-in app, in pt-BR to match the UI. Use these, not string literals.

/**
 * The public demo (/demo) shows these same screens on made-up data, in the browser only.
 * Inside it every link below starts with /demo, so clicks stay in the demo.
 */
export const DEMO_BASE = "/demo";

/**
 * The same demo for an account with both features turned off by staff (PRD 0010), to show
 * the locks and the admin switches. Its own saved state; links stay under it.
 */
export const DEMO_FREE_BASE = "/demo-free";

/** Longest first is not needed: "/demo" never matches "/demo-free/…" (see isUnder). */
const DEMO_BASES = [DEMO_BASE, DEMO_FREE_BASE] as const;
export type DemoBase = (typeof DEMO_BASES)[number];

/** The demo prefix of a path, or null outside the demo. */
export function demoBaseOf(pathname: string): DemoBase | null {
  return DEMO_BASES.find((demoBase) => isUnder(pathname, demoBase)) ?? null;
}

/**
 * The staff-only admin area (PRD 0006). Not linked from the app. The demo has a copy on
 * made-up numbers and accounts at /demo/admin, so its links follow the demo prefix too.
 */
export const ADMIN_BASE = "/admin";

/** The open demo's prefix, in the browser; always null on the server. */
export function currentDemoBase(): DemoBase | null {
  return typeof window === "undefined" ? null : demoBaseOf(window.location.pathname);
}

/** True in the browser while a demo is open; always false on the server. */
export function inDemo(): boolean {
  return currentDemoBase() !== null;
}

const base = () => currentDemoBase() ?? "";

/** The app's paths without the demo prefix. */
const paths = {
  board: "/quadro",
  skipped: "/quadro/ignorados",
  conversation: "/conversa",
  contacts: "/contatos",
  stats: "/stats",
  agenda: "/agenda",
  newBoard: "/quadros/novo",
  customBoard: "/quadros",
  settings: "/configuracoes",
} as const;

/**
 * The signed-in app's paths (and everything under them). The proxy sends a visitor without
 * a session from these to /entrar; any other address gets the 404 (PRD 0007, D171).
 * tests/guards/protected-paths.test.ts keeps this in step with the folders in src/app/(app).
 */
export const APP_PATHS: readonly string[] = Object.values(paths);

export const routes = {
  login: "/entrar",
  /** Public: what Pinbox does with your data (PRD 0006 req. 32, D158). */
  privacy: "/privacidade",
  get admin() {
    return `${base()}${ADMIN_BASE}`;
  },
  get adminUsers() {
    return `${base()}${ADMIN_BASE}/usuarios`;
  },
  get board() {
    return `${base()}${paths.board}`;
  },
  get skipped() {
    return `${base()}${paths.skipped}`;
  },
  conversation: (threadId: string) =>
    `${base()}${paths.conversation}/${encodeURIComponent(threadId)}`,
  get contacts() {
    return `${base()}${paths.contacts}`;
  },
  /** Stats for nerds (PRD 0002 §4.5). */
  get stats() {
    return `${base()}${paths.stats}`;
  },
  /** The Agenda (PRD 0002 §4.8). */
  get agenda() {
    return `${base()}${paths.agenda}`;
  },
  /** An event's .ics download (PRD 0002 req. 50). */
  ics: (eventId: string) => `${base()}${paths.agenda}/${encodeURIComponent(eventId)}/ics`,
  get newBoard() {
    return `${base()}${paths.newBoard}`;
  },
  /** The board with "Sugerir quadros" open, from any other page (PRD 0008 req. 3, D212). */
  get suggestBoards() {
    return `${base()}${paths.board}?sugerir=1`;
  },
  customBoard: (boardId: string) => `${base()}${paths.customBoard}/${encodeURIComponent(boardId)}`,
  get settings() {
    return `${base()}${paths.settings}`;
  },
  /** Settings → "Conexão com IA", from the board's no-AI and error states (D2, D8). */
  get settingsLlm() {
    return `${base()}${paths.settings}#conexao-ia`;
  },
  /** Settings › "Ler e-mails dos últimos" (PRD 0002 req. 7: "Mudar o padrão"). */
  get settingsReadWindow() {
    return `${base()}${paths.settings}#periodo-de-leitura`;
  },
};

/** The anchor of the "Conexão com IA" section on the Settings page. */
export const LLM_SECTION_ID = "conexao-ia";
export const READ_WINDOW_ANCHOR = "periodo-de-leitura";

/** Which sidebar item a page belongs to, so it can be marked as current (PRD req. 66). */
export type SidebarSection =
  | { kind: "board" }
  | { kind: "contacts" }
  | { kind: "stats" }
  | { kind: "agenda" }
  | { kind: "settings" }
  | { kind: "new-board" }
  | { kind: "custom-board"; boardId: string }
  | { kind: "none" };

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function sidebarSection(pathname: string): SidebarSection {
  // The demo's pages are the app's under /demo (or /demo-free).
  const demoBase = demoBaseOf(pathname);
  const path = demoBase ? pathname.slice(demoBase.length) || "/" : pathname;
  // Skipped list and conversation pages belong to the main board, as in the design.
  if (isUnder(path, paths.board) || isUnder(path, paths.conversation)) return { kind: "board" };
  if (isUnder(path, paths.contacts)) return { kind: "contacts" };
  if (isUnder(path, paths.stats)) return { kind: "stats" };
  if (isUnder(path, paths.agenda)) return { kind: "agenda" };
  if (isUnder(path, paths.settings)) return { kind: "settings" };
  if (isUnder(path, paths.newBoard)) return { kind: "new-board" };
  const board = /^\/quadros\/([^/]+)/.exec(path);
  if (board) return { kind: "custom-board", boardId: decodeURIComponent(board[1]) };
  return { kind: "none" };
}
