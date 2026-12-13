"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  contactFilters,
  contactsView,
  type ContactFilter,
  type ContactRow,
  type ContactStatusKind,
} from "@/lib/contacts";
import { filterLabel, pageTitle } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { initials } from "@/lib/format";
import { routes } from "@/lib/routes";
import { SearchIcon } from "../icons";
import { Tag, type TagTone } from "../ui/Tag";

export const contactsCopy = {
  title: pageTitle.contacts,
  intro:
    "Criados a partir das pessoas com quem você troca e-mails. Atualizados a cada sincronização.",
  search: "Buscar contatos",
  searchPlaceholder: "Buscar por nome, empresa ou assunto",
  filters: "Filtrar contatos",
  table: "Contatos",
  columns: {
    contact: "Contato",
    company: "Empresa",
    lastEmail: "Último e-mail",
    threads: "Conversas",
    openTopic: "Assunto em aberto",
    status: "Status",
  },
  empty: "Nenhum contato ainda. Eles aparecem conforme seus e-mails são sincronizados.",
  noMatch: (query: string) =>
    query.trim()
      ? `Nenhum contato encontrado para “${query.trim()}”.`
      : "Nenhum contato com este status.",
  showing: (n: number) => (n === 1 ? "1 contato" : `${n} contatos`),
} as const;

/** The notes' colors (PRD req. 38), as in the design; "Sem contato" isn't in it. */
export const contactStatusTone: Record<ContactStatusKind, TagTone> = {
  WAITING_ON_YOU: "lime",
  DEADLINE: "orange",
  NEEDS_ACTION: "black",
  AWAITING_REPLY: "white",
  OUT_OF_TOUCH: "cream",
  UP_TO_DATE: "gray",
};

const cell = "border-b border-gray-600 px-4 py-3 align-middle";
const head = "border-b border-gray-600 bg-gray-400 px-4 py-3 text-left font-bold";

/**
 * The Contacts screen (PRD req. 37–40; task 8.3), as on the design: title and search,
 * filter buttons with counts, and the table, which scrolls sideways on narrow screens.
 */
export function ContactsScreen({ contacts }: { contacts: ContactRow[] }) {
  const [filter, setFilter] = useState<ContactFilter>("ALL");
  const [query, setQuery] = useState("");
  const searchId = useId();
  const view = contactsView(contacts, filter, query);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-heading-h4">{contactsCopy.title}</h1>
          <p className="text-body-m">{contactsCopy.intro}</p>
        </div>
        {contacts.length > 0 && (
          <div className="relative w-80 max-w-full">
            <label htmlFor={searchId} className="sr-only">
              {contactsCopy.search}
            </label>
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={contactsCopy.searchPlaceholder}
              className="h-12 w-full rounded-m bg-gray-400 pr-12 pl-4 text-body-s placeholder:text-black/70"
            />
            <SearchIcon className="pointer-events-none absolute top-3.5 right-4" />
          </div>
        )}
      </header>

      {contacts.length === 0 ? (
        <p className="text-body-m">{contactsCopy.empty}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div role="group" aria-label={contactsCopy.filters} className="flex flex-wrap gap-2">
              {contactFilters.map(({ id, label }) => {
                const on = id === filter;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter(id)}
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
            <p role="status" className="sr-only">
              {contactsCopy.showing(view.rows.length)}
            </p>
          </div>

          {view.rows.length === 0 ? (
            <p className="text-body-m">{contactsCopy.noMatch(query)}</p>
          ) : (
            // A focusable region, so keyboard users can scroll it sideways (req. 40).
            <div
              role="region"
              aria-label={contactsCopy.table}
              tabIndex={0}
              className="overflow-x-auto rounded-m shadow-card"
            >
              <table className="w-full min-w-[1040px] bg-white text-body-s nav:min-w-[900px]">
                <thead>
                  <tr>
                    <th scope="col" className={cx(head, "w-[26%] pl-6")}>
                      {contactsCopy.columns.contact}
                    </th>
                    <th scope="col" className={cx(head, "w-[15%]")}>
                      {contactsCopy.columns.company}
                    </th>
                    <th scope="col" className={cx(head, "w-[11%]")}>
                      {contactsCopy.columns.lastEmail}
                    </th>
                    <th scope="col" className={cx(head, "w-[9%] text-right")}>
                      {contactsCopy.columns.threads}
                    </th>
                    <th scope="col" className={cx(head, "w-[22%]")}>
                      {contactsCopy.columns.openTopic}
                    </th>
                    <th scope="col" className={cx(head, "w-[17%] pr-6")}>
                      {contactsCopy.columns.status}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((row) => (
                    <ContactTableRow key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ContactTableRow({ row }: { row: ContactRow }) {
  return (
    <tr>
      <th scope="row" className={cx(cell, "pl-6 text-left font-normal")}>
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 flex-none items-center justify-center rounded-full bg-gray-500 text-body-xss font-bold"
          >
            {initials(row.name, row.email)}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="font-bold break-words">{row.name ?? row.email}</span>
            {/* One line: a broken address is hard to read, and the table scrolls (10.7). */}
            {row.name && <span className="whitespace-nowrap">{row.email}</span>}
          </div>
        </div>
      </th>
      <td className={cell}>{row.company}</td>
      <td className={cell}>{row.lastEmail}</td>
      <td className={cx(cell, "text-right")}>{row.threads}</td>
      <td className={cell}>
        {row.openTopic && (
          <Link
            href={routes.conversation(row.openTopic.threadId)}
            className="inline-flex min-h-11 items-center font-medium"
          >
            {row.openTopic.title}
          </Link>
        )}
      </td>
      <td className={cx(cell, "pr-6")}>
        <Tag
          tone={contactStatusTone[row.status.kind]}
          // PRD 0005 req. 32: a white chip with a 1 px black border.
          className={row.status.kind === "AWAITING_REPLY" ? "border border-black" : undefined}
        >
          {row.status.label}
        </Tag>
      </td>
    </tr>
  );
}
