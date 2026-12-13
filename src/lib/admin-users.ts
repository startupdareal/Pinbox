// The Usuários page's URL state (PRD 0006 req. 25–27; D151, D152). Shared by the server
// loader and the client controls.

export const USER_FILTERS = ["todos", "gmail", "ia", "inativos"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export const USERS_PAGE_SIZE = 25;
/** Longer searches are cut: nobody types a 100-character name. */
export const SEARCH_MAX = 100;
/** "Inativos há 4+ dias": no activity day in the last 4 days, today included. */
export const INACTIVE_DAYS = 4;
/** The search box updates the URL this long after typing stops (D151). */
export const SEARCH_DEBOUNCE_MS = 300;

export type UsersQuery = { q: string; filter: UserFilter; page: number };

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseUsersQuery(params: Params): UsersQuery {
  const q = (first(params.q) ?? "").trim().slice(0, SEARCH_MAX);
  const rawFilter = first(params.filtro);
  const filter = USER_FILTERS.includes(rawFilter as UserFilter)
    ? (rawFilter as UserFilter)
    : "todos";
  const page = Number.parseInt(first(params.pagina) ?? "", 10);
  return { q, filter, page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 1 };
}

/** The `?usuario=` of the open drawer, if it looks like an ID. */
export function parseOpenUser(params: Params): string | null {
  const id = first(params.usuario);
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id.toLowerCase() : null;
}

/** The list's URL, defaults left out. */
export function usersSearch(query: Partial<UsersQuery>): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.filter && query.filter !== "todos") params.set("filtro", query.filter);
  if (query.page && query.page > 1) params.set("pagina", String(query.page));
  const search = params.toString();
  return search ? `?${search}` : "";
}

/** The first 8 characters (req. 27, D155). */
export function shortId(id: string): string {
  return `${id.slice(0, 8)}…`;
}

/** D157: the typed text matches the email without any whitespace, case ignored. */
export function emailMatches(typed: string, email: string): boolean {
  const clean = (text: string) => text.replace(/\s+/g, "").toLowerCase();
  return clean(typed) !== "" && clean(typed) === clean(email);
}

/** The UUID range holding every ID that starts with `text`, or null if it can't be an ID start. */
export function idPrefixRange(text: string): { gte: string; lte: string } | null {
  const hex = text.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{1,32}$/.test(hex)) return null;
  const uuid = (h: string) =>
    `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return { gte: uuid(hex.padEnd(32, "0")), lte: uuid(hex.padEnd(32, "f")) };
}
