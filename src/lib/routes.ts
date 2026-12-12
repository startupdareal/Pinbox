// URL paths of the signed-in app, in pt-BR to match the UI. Use these, not string literals.

export const routes = {
  login: "/entrar",
  board: "/quadro",
  skipped: "/quadro/ignorados",
  conversation: (threadId: string) => `/conversa/${encodeURIComponent(threadId)}`,
  contacts: "/contatos",
  /** Stats for nerds (PRD 0002 §4.5). */
  stats: "/stats",
  /** The Agenda (PRD 0002 §4.8). */
  agenda: "/agenda",
  newBoard: "/quadros/novo",
  customBoard: (boardId: string) => `/quadros/${encodeURIComponent(boardId)}`,
  settings: "/configuracoes",
  /** Settings → "Conexão com IA", from the board's no-AI and error states (D2, D8). */
  settingsLlm: "/configuracoes#conexao-ia",
  /** Settings › "Ler e-mails dos últimos" (PRD 0002 req. 7: "Mudar o padrão"). */
  settingsReadWindow: "/configuracoes#periodo-de-leitura",
} as const;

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
  // Skipped list and conversation pages belong to the main board, as in the design.
  if (isUnder(pathname, routes.board) || isUnder(pathname, "/conversa")) return { kind: "board" };
  if (isUnder(pathname, routes.contacts)) return { kind: "contacts" };
  if (isUnder(pathname, routes.stats)) return { kind: "stats" };
  if (isUnder(pathname, routes.agenda)) return { kind: "agenda" };
  if (isUnder(pathname, routes.settings)) return { kind: "settings" };
  if (isUnder(pathname, routes.newBoard)) return { kind: "new-board" };
  const board = /^\/quadros\/([^/]+)/.exec(pathname);
  if (board) return { kind: "custom-board", boardId: decodeURIComponent(board[1]) };
  return { kind: "none" };
}
