import { normalizeSearch } from "./board";

// The Contacts screen's rows, filters and search (PRD req. 37–39; task 8.3). The server
// works out each row (src/server/queries/contacts.ts); filtering and search run in the
// page as the user types, like the board's (D23).

export type ContactStatusKind =
  "WAITING_ON_YOU" | "DEADLINE" | "NEEDS_ACTION" | "AWAITING_REPLY" | "OUT_OF_TOUCH" | "UP_TO_DATE";

export type ContactRow = {
  id: string;
  name: string | null;
  email: string;
  company: string | null;
  /** "Hoje", "Ontem", "07/12". */
  lastEmail: string;
  threads: number;
  /** The newest open note with them on the board, linking to its summary. */
  openTopic: { title: string; threadId: string } | null;
  status: { kind: ContactStatusKind; label: string };
};

export type ContactFilter = "ALL" | ContactStatusKind;

/** The filter buttons, in the board's order (D26). */
export const contactFilters: { id: ContactFilter; label: string }[] = [
  { id: "ALL", label: "Todos" },
  { id: "WAITING_ON_YOU", label: "Esperando por você" },
  { id: "DEADLINE", label: "Prazos" },
  { id: "NEEDS_ACTION", label: "Precisa de ação" },
  // PRD 0005 req. 32: they owe the user a reply.
  { id: "AWAITING_REPLY", label: "Aguardando resposta" },
  { id: "OUT_OF_TOUCH", label: "Sem contato" },
  { id: "UP_TO_DATE", label: "Em dia" },
];

/** Every word of the query appears in the name, email, company or open topic (req. 39). */
export function matchesContact(row: ContactRow, query: string): boolean {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearch(
    [row.name ?? "", row.email, row.company ?? "", row.openTopic?.title ?? ""].join("\n"),
  );
  return words.every((word) => haystack.includes(word));
}

export type ContactsView = {
  rows: ContactRow[];
  /** The counts don't change with the search, as on the board (D23). */
  counts: Record<ContactFilter, number>;
};

export function contactsView(
  rows: readonly ContactRow[],
  filter: ContactFilter,
  query: string,
): ContactsView {
  const counts = Object.fromEntries(contactFilters.map((f) => [f.id, 0])) as Record<
    ContactFilter,
    number
  >;
  counts.ALL = rows.length;
  for (const row of rows) counts[row.status.kind] += 1;
  return {
    rows: rows.filter(
      (row) => (filter === "ALL" || row.status.kind === filter) && matchesContact(row, query),
    ),
    counts,
  };
}
