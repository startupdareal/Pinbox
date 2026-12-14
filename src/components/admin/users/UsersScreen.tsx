"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { adminUsersCopy as copy } from "@/lib/admin-copy";
import { formatCount, formatDate, formatSeen } from "@/lib/admin-format";
import {
  SEARCH_DEBOUNCE_MS,
  SEARCH_MAX,
  USER_FILTERS,
  shortId,
  usersSearch,
  type UserFilter,
  type UsersQuery,
} from "@/lib/admin-users";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { lockedLabel, offFeatures, type FeatureName } from "@/lib/features";
import type { UsersPage } from "@/server/admin/users";
import { LockIcon, SearchIcon } from "../../icons";
import { AiStateText, GmailChip, aiName, displayName } from "./labels";
import { UserDrawer, type UserActions } from "./UserDrawer";

export type UsersScreenProps = {
  data: UsersPage;
  query: UsersQuery;
  /** The server's clock, so "Hoje" and "Ontem" match on both sides. */
  now: Date;
  staffName: string;
  /** ADMIN: "Excluir conta…" shows (req. 31). */
  canDelete: boolean;
  /** ADMIN: the "Funcionalidades" switches work (PRD 0010, D234). */
  canEditFeatures: boolean;
  /** The drawer's server calls: the page's actions, or the demo's. */
  actions: UserActions;
};

/** Usuários (PRD 0006 §4.5): search, filters, the table and the details drawer. */
export function UsersScreen({
  data,
  query,
  now,
  staffName,
  canDelete,
  canEditFeatures,
  actions,
}: UsersScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(query.q);
  const pushed = useRef(query.q);
  // Switches saved in the drawer since this list loaded; a new list starts clean.
  const [changed, setChanged] = useState<{
    data: UsersPage;
    off: Record<string, FeatureName[]>;
  }>({ data, off: {} });
  const changedNow = changed.data === data ? changed.off : {};
  const offOf = (userId: string, off: FeatureName[]) => changedNow[userId] ?? off;

  // A new URL (back, a filter) brings its search in, unless it's the one just typed.
  useEffect(() => {
    if (query.q !== pushed.current) {
      pushed.current = query.q;
      setQ(query.q);
    }
  }, [query.q]);

  // The URL follows the box 300 ms after typing stops (D151), back on page 1.
  useEffect(() => {
    const text = q.trim();
    if (text === pushed.current) return;
    const timer = setTimeout(() => {
      pushed.current = text;
      router.replace(`${pathname}${usersSearch({ q: text, filter: query.filter })}`, {
        scroll: false,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, query.filter, pathname, router]);

  const pickFilter = (filter: UserFilter) =>
    router.push(`${pathname}${usersSearch({ q: query.q, filter })}`, { scroll: false });

  const { rows, matches, counts, page, pages } = data;
  const cell = "border-b border-gray-600 px-2.5 py-3 align-middle";
  const head = "border-b border-gray-600 px-2.5 py-3 font-bold whitespace-nowrap";

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-heading-h4">{copy.title}</h1>
        <p className="text-body-m">{copy.subtitle}</p>
      </header>

      <div className="-mt-6 flex flex-wrap items-center justify-between gap-4">
        <label className="flex h-12 max-w-[520px] flex-[1_1_360px] items-center gap-2 rounded-m bg-gray-400 px-4">
          <SearchIcon aria-hidden="true" className="size-5 shrink-0" />
          <span className="sr-only">{copy.search}</span>
          <input
            type="search"
            value={q}
            maxLength={SEARCH_MAX}
            onChange={(event) => setQ(event.target.value)}
            placeholder={copy.search}
            className="h-11 min-w-0 flex-auto bg-transparent text-body-m outline-offset-4 placeholder:text-black/70"
          />
        </label>
        <div role="group" aria-label={copy.filtersLabel} className="flex flex-wrap gap-2">
          {USER_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={filter === query.filter}
              onClick={() => pickFilter(filter)}
              className={buttonClasses({
                variant: filter === query.filter ? "primary" : "secondary",
                size: "s",
              })}
            >
              {copy.filters[filter]} · {formatCount(counts[filter])}
            </button>
          ))}
        </div>
      </div>

      <div className="-mt-6 overflow-x-auto rounded-m bg-white shadow-card">
        <table className="w-full border-separate border-spacing-0 text-left text-body-s [&_tbody_tr:last-child>*]:border-b-0">
          <caption className="sr-only">{copy.caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={cx(head, "pl-6")}>
                {copy.columns.person}
              </th>
              <th scope="col" className={head}>
                {copy.columns.id}
              </th>
              <th scope="col" className={head}>
                {copy.columns.since}
              </th>
              <th scope="col" className={head}>
                {copy.columns.gmail}
              </th>
              <th scope="col" className={head}>
                {copy.columns.ai}
              </th>
              <th scope="col" className={head}>
                {copy.columns.seen}
              </th>
              <th scope="col" className={cx(head, "text-right")}>
                {copy.columns.notes}
                <span className="block text-body-xss font-normal">{copy.columns.notesPeriod}</span>
              </th>
              <th scope="col" className={cx(head, "pr-6")}>
                <span className="sr-only">{copy.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => (
              <tr key={user.id} className="hover:[&>*]:bg-gray-300">
                <th scope="row" className={cx(cell, "pl-6 font-normal")}>
                  <span className="flex flex-col">
                    <span className="flex items-center gap-1.5">
                      <strong className="font-bold">{displayName(user)}</strong>
                      <LockedFeatures off={offOf(user.id, user.off)} />
                    </span>
                    {user.name?.trim() && <span>{user.email}</span>}
                  </span>
                </th>
                <td className={cell}>
                  <span className="font-mono text-[13px]">{shortId(user.id)}</span>
                </td>
                <td className={cx(cell, "whitespace-nowrap")}>{formatDate(user.createdAt)}</td>
                <td className={cell}>
                  <GmailChip state={user.gmail} />
                </td>
                <td className={cx(cell, "whitespace-nowrap")}>
                  <span className="flex flex-col">
                    <span>{aiName(user.ai)}</span>
                    <AiStateText state={user.ai.state} />
                  </span>
                </td>
                <td className={cx(cell, "whitespace-nowrap")}>
                  {formatSeen(user.lastSeenAt, now)}
                </td>
                <td className={cx(cell, "text-right tabular-nums")}>{formatCount(user.notes)}</td>
                <td className={cx(cell, "pr-6 text-right")}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={copy.detailsLabel(displayName(user))}
                    onClick={() => openDrawer(user.id)}
                    className={buttonClasses({ variant: "secondary", size: "s" })}
                  >
                    {copy.details}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-6 py-10 text-center text-body-m">
            {query.q ? copy.noMatch(query.q) : copy.emptyFilter}
          </p>
        )}
      </div>

      <div className="-mt-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-body-s">{copy.shown(rows.length, matches)}</p>
        {pages > 1 && (
          <nav aria-label={copy.pages} className="flex items-center gap-4 text-body-s">
            {page > 1 && (
              <Link
                href={`${pathname}${usersSearch({ ...query, page: page - 1 })}`}
                className={buttonClasses({ variant: "secondary", size: "s" })}
              >
                {copy.previous}
              </Link>
            )}
            <span aria-current="page">{copy.pageOf(page, pages)}</span>
            {page < pages && (
              <Link
                href={`${pathname}${usersSearch({ ...query, page: page + 1 })}`}
                className={buttonClasses({ variant: "secondary", size: "s" })}
              >
                {copy.next}
              </Link>
            )}
          </nav>
        )}
      </div>

      <UserDrawer
        actions={actions}
        now={now}
        staffName={staffName}
        canDelete={canDelete}
        canEditFeatures={canEditFeatures}
        onDeleted={() => router.refresh()}
        onFeaturesChanged={(userId, features) =>
          setChanged({ data, off: { ...changedNow, [userId]: offFeatures(features) } })
        }
      />
    </>
  );
}

/** `?usuario=` in the URL without a server round trip (D152): back closes the drawer. */
function openDrawer(userId: string) {
  const params = new URLSearchParams(window.location.search);
  params.set("usuario", userId);
  window.history.pushState({ pinboxDrawer: true }, "", `?${params.toString()}`);
}

/**
 * The padlock next to a name (PRD 0010 req. 7): a 22 px tile named after what is off, so
 * staff see it in the list without opening the drawer.
 */
function LockedFeatures({ off }: { off: readonly FeatureName[] }) {
  const label = lockedLabel(off);
  if (!label) return null;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex size-[22px] flex-none items-center justify-center rounded-[6px] bg-gray-400"
    >
      <LockIcon size={14} />
    </span>
  );
}
