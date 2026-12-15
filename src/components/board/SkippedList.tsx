"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SkipReason } from "@/generated/prisma/enums";
import {
  actions,
  filterLabel,
  plural,
  skippedHeading,
  skipReasonLabel,
  skipReasonPlural,
  pageTitle,
} from "@/lib/copy";
import { categoryLabel, type BoardCategory } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { formatRelative } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { SkippedItem } from "@/server/queries/skipped";
import { Button } from "../ui/Button";
import { Tag } from "../ui/Tag";
import { useToast } from "../ui/Toast";
import { SKIP_REASON_ORDER } from "./SkippedStrip";

export const skippedCopy = {
  title: pageTitle.skipped,
  back: "Voltar ao quadro",
  intro:
    "E-mails que o Pinbox deixou fora do quadro. Se algum importa, mande para o quadro: o Pinbox aprende com isso.",
  filters: "Filtrar por motivo",
  all: "Todos",
  none: "Nenhum e-mail ficou fora do quadro.",
  noneForReason: "Nenhum e-mail com esse motivo.",
  moved: "Movido para o quadro.",
  /** The note's category is switched off in Settings, so the board hides it (D13). */
  movedOff: (label: string) =>
    `Movido para ${label}, que está desligado em Configurações. Ligue para ver no quadro.`,
  failed: "Não foi possível salvar. Tente de novo.",
} as const;

type Filter = "ALL" | SkipReason;

export type SkippedListProps = {
  items: SkippedItem[];
  timeZone: string;
  /** ISO time the page was made on the server. */
  now: string;
  /** "Deveria estar no quadro" (server action). */
  moveToBoard: (noteId: string) => Promise<{ ok: boolean; offCategory?: BoardCategory }>;
};

/**
 * The skipped list, /quadro/ignorados (PRD req. 28, 31; D7; task 6.7): reason filter
 * chips and one row per skipped thread with subject, sender, reason, date and "Deveria
 * estar no quadro", which moves it to the board at once (optimistic) and saves the click.
 */
export function SkippedList({ items, timeZone, now, moveToBoard }: SkippedListProps) {
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [moved, setMoved] = useState<ReadonlySet<string>>(() => new Set());
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusIndex = useRef<number | null>(null);
  const at = new Date(now);

  const visible = moved.size ? items.filter((i) => !moved.has(i.noteId)) : items;
  const counts = new Map<SkipReason, number>();
  for (const item of visible) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  const reasons = SKIP_REASON_ORDER.filter((reason) => counts.has(reason));
  // A reason whose last row just left falls back to All.
  const active: Filter = filter !== "ALL" && !counts.has(filter) ? "ALL" : filter;
  const shown = active === "ALL" ? visible : visible.filter((i) => i.reason === active);

  // After a row leaves, focus the next row's button (or the heading), so keyboard users
  // keep their place.
  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("button");
    const next = buttons?.length ? buttons[Math.min(index, buttons.length - 1)] : null;
    (next ?? headingRef.current)?.focus();
  }, [moved]);

  const setItemMoved = (noteId: string, gone: boolean) =>
    setMoved((current) => {
      const next = new Set(current);
      if (gone) next.add(noteId);
      else next.delete(noteId);
      return next;
    });

  async function move(item: SkippedItem) {
    focusIndex.current = shown.findIndex((i) => i.noteId === item.noteId);
    setItemMoved(item.noteId, true);
    let ok = false;
    let offCategory: BoardCategory | undefined;
    try {
      ({ ok, offCategory } = await moveToBoard(item.noteId));
    } catch {
      ok = false;
    }
    if (!ok) {
      setItemMoved(item.noteId, false);
      toast.show({ message: skippedCopy.failed });
      return;
    }
    toast.show({
      message: offCategory ? skippedCopy.movedOff(categoryLabel[offCategory]) : skippedCopy.moved,
    });
    router.refresh();
  }

  return (
    <div className="flex w-full max-w-[960px] flex-col gap-8">
      <header className="flex flex-col gap-2">
        <Link
          href={routes.board}
          className="inline-flex min-h-11 items-center self-start text-body-s font-bold"
        >
          ← {skippedCopy.back}
        </Link>
        <h1 ref={headingRef} tabIndex={-1} className="text-heading-h4 outline-none">
          {skippedCopy.title}
        </h1>
        <p className="text-body-m">
          {visible.length > 0 ? `${skippedHeading(visible.length)}. ` : ""}
          {skippedCopy.intro}
        </p>
      </header>

      {visible.length === 0 ? (
        <p className="text-body-m">{skippedCopy.none}</p>
      ) : (
        <>
          <div role="group" aria-label={skippedCopy.filters} className="flex flex-wrap gap-2">
            {(["ALL", ...reasons] as Filter[]).map((id) => {
              const on = id === active;
              const label = id === "ALL" ? skippedCopy.all : skipReasonPlural[id];
              const count = id === "ALL" ? visible.length : (counts.get(id) ?? 0);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(id)}
                  className={cx(
                    "h-11 rounded-full border px-4 text-body-s transition-colors duration-200",
                    on
                      ? "border-black bg-black font-bold text-white"
                      : "border-gray-700 bg-white hover:bg-gray-400",
                  )}
                >
                  {filterLabel(label, count)}
                </button>
              );
            })}
          </div>

          {shown.length === 0 ? (
            <p className="text-body-m">{skippedCopy.noneForReason}</p>
          ) : (
            <ul
              ref={listRef}
              className="flex flex-col divide-y divide-gray-600 rounded-m bg-gray-300"
            >
              {shown.map((item) => (
                <li key={item.noteId} className="flex flex-wrap items-center gap-4 px-6 py-4">
                  <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
                    <Link
                      href={routes.conversation(item.threadId)}
                      className="flex min-h-11 min-w-0 items-center text-body-m font-bold"
                    >
                      <span className="truncate">{item.subject || "(sem assunto)"}</span>
                    </Link>
                    <span className="truncate text-body-s">
                      {item.sender.name
                        ? `${item.sender.name} · ${item.sender.email}`
                        : item.sender.email}
                    </span>
                  </div>
                  <Tag tone="white">{skipReasonLabel[item.reason]}</Tag>
                  <time dateTime={item.sortAt} className="w-20 text-body-s whitespace-nowrap">
                    {formatRelative(new Date(item.sortAt), at, timeZone)}
                  </time>
                  <Button
                    variant="secondary"
                    size="s"
                    aria-label={`${actions.shouldBeOnBoard}: ${item.subject || "(sem assunto)"}`}
                    onClick={() => void move(item)}
                  >
                    {actions.shouldBeOnBoard}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="sr-only" role="status">
            {plural(shown.length, "e-mail", "e-mails")}
          </p>
        </>
      )}
    </div>
  );
}
