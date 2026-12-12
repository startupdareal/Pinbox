"use client";

// The Agenda (PRD 0002 §4.8; tasks 9.1–9.5): toolbar, legend, the week grid or the list,
// and the detail panel. The week and view are in the URL and reload the data (D52); the
// selected event is in the URL too, but changing it doesn't reload.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { hideAgendaEvent, undoHideAgendaEvent } from "@/app/(app)/agenda/actions";
import {
  agendaUrl,
  dayLabel,
  detailWhen,
  eventOnDay,
  HOUR_HEIGHT,
  hourRange,
  listGroups,
  listWhen,
  namesLabel,
  placeDay,
  statusLabel,
  timeRange,
  upcomingText,
  weekDays,
  weekdayShort,
  weekHeading,
  whenLabel,
  type AgendaEvent,
  type AgendaView,
} from "@/lib/agenda";
import { pageTitle, type BoardCategory } from "@/lib/copy";
import { routes } from "@/lib/routes";
import { cx } from "@/lib/cx";
import { addDays, mondayOf } from "@/lib/local-day";
import type { HideResult } from "@/server/calendar/hide";
import type { AgendaData } from "@/server/queries/agenda";
import { ChevronLeftIcon, ChevronRightIcon } from "../icons";
import { SegmentedControl } from "../ui/SegmentedControl";
import { useToast } from "../ui/Toast";

export const agendaCopy = {
  title: pageTitle.agenda,
  subtitle:
    "Reuniões, entrevistas e prazos encontrados nos seus e-mails viram compromissos aqui, sozinhos. Nada é criado nem alterado no seu Google Agenda.",
  previous: "Semana anterior",
  next: "Próxima semana",
  today: "Hoje",
  view: "Visualização",
  listHeading: "Próximos compromissos",
  legend: "Legenda",
  allDay: "Dia todo",
  panel: "Detalhes do compromisso",
  pickOne: "Clique num compromisso para ver de qual e-mail ele veio.",
  emptyList: "Nenhum compromisso nos próximos 60 dias.",
  emptyWeek: "Nenhum compromisso nesta semana.",
  from: "Veio do e-mail",
  download: "Baixar .ics",
  notAnEvent: "Não é um compromisso",
  removed: "Removido da agenda.",
  undo: "Desfazer",
  failed: "Não foi possível remover. Tente de novo.",
} as const;

const VIEWS = [
  { value: "semana", label: "Semana" },
  { value: "lista", label: "Lista" },
] as const;

/** An event's color is its note's category (req. 46). */
const categoryStyle: Record<BoardCategory, { fill: string; border: string; label: string }> = {
  NEEDS_REPLY: { fill: "bg-primary", border: "border-primary", label: "Precisa responder" },
  NEEDS_ACTION: { fill: "bg-white", border: "border-gray-800", label: "Precisa de ação" },
  DEADLINE: { fill: "bg-tertiary", border: "border-gray-700", label: "Prazos" },
  GOOD_TO_KNOW: { fill: "bg-gray-500", border: "border-gray-500", label: "Para saber" },
};
const LEGEND: BoardCategory[] = ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE", "GOOD_TO_KNOW"];

const pad = (n: number) => String(n).padStart(2, "0");

/** "Não é um compromisso" and its undo. The page passes the server actions; the demo its own. */
export type AgendaActions = {
  hide: (eventId: string) => Promise<HideResult>;
  undoHide: (feedbackId: string) => Promise<{ ok: boolean }>;
};

/** The route names the file itself; a link made in the browser names it here. */
export type IcsLink = { href: string; fileName?: string };

const serverActions: AgendaActions = { hide: hideAgendaEvent, undoHide: undoHideAgendaEvent };

export function AgendaScreen({
  data,
  actions = serverActions,
  ics = (event) => ({ href: routes.ics(event.id) }),
}: {
  data: AgendaData;
  actions?: AgendaActions;
  /** "Baixar .ics": the download route, or a file made in the browser (the demo). */
  ics?: (event: AgendaEvent) => IcsLink;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const { timeZone, today, params } = data;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(data.selected?.id ?? null);

  const events = useMemo(() => data.events.filter((e) => !hidden.has(e.id)), [data.events, hidden]);
  const selected =
    selectedId === null || hidden.has(selectedId)
      ? null
      : (events.find((e) => e.id === selectedId) ??
        (data.selected?.id === selectedId ? data.selected : null));

  const go = (next: { week?: string; view?: AgendaView }) => {
    const url = agendaUrl({ ...params, ...next, eventId: null }, today);
    startTransition(() => router.push(url, { scroll: false }));
  };

  const select = (event: AgendaEvent) => {
    setSelectedId(event.id);
    // Next.js keeps useSearchParams in step with the native History API.
    window.history.replaceState(null, "", agendaUrl({ ...params, eventId: event.id }, today));
  };

  const hide = async (event: AgendaEvent) => {
    const result = await actions.hide(event.id);
    if (!result.ok) {
      toast.show({ message: agendaCopy.failed });
      return;
    }
    setHidden((current) => new Set(current).add(event.id));
    setSelectedId(null);
    window.history.replaceState(null, "", agendaUrl({ ...params, eventId: null }, today));
    toast.show({
      message: agendaCopy.removed,
      action: {
        label: agendaCopy.undo,
        onClick: async () => {
          const undone = await actions.undoHide(result.feedbackId);
          if (!undone.ok) return;
          setHidden((current) => {
            const next = new Set(current);
            next.delete(event.id);
            return next;
          });
          router.refresh();
        },
      },
    });
    router.refresh(); // the footer's count
  };

  const isWeek = params.view === "semana";
  const thisWeek = mondayOf(today);

  return (
    <div className="flex flex-col gap-6" aria-busy={pending || undefined}>
      <header className="flex flex-col gap-2">
        <h1 className="text-heading-h4">{agendaCopy.title}</h1>
        <p className="max-w-[760px] text-body-m">{agendaCopy.subtitle}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <NavButton
            label={agendaCopy.previous}
            disabled={!isWeek}
            onClick={() => go({ week: addDays(params.week, -7) })}
          >
            <ChevronLeftIcon />
          </NavButton>
          <NavButton
            label={agendaCopy.next}
            disabled={!isWeek}
            onClick={() => go({ week: addDays(params.week, 7) })}
          >
            <ChevronRightIcon />
          </NavButton>
          <h2 className="mx-2 text-content-m" aria-live="polite">
            {isWeek ? weekHeading(params.week) : agendaCopy.listHeading}
          </h2>
          <button
            type="button"
            onClick={() => go({ week: thisWeek, view: "semana" })}
            className="h-10 rounded-m bg-gray-400 px-4 text-button-m"
          >
            {agendaCopy.today}
          </button>
        </div>
        <SegmentedControl
          label={agendaCopy.view}
          hideLabel
          options={VIEWS}
          value={params.view}
          onChange={(view) => go({ view })}
        />
      </div>

      <ul aria-label={agendaCopy.legend} className="flex flex-wrap gap-x-5 gap-y-2">
        {LEGEND.map((category) => (
          <li key={category} className="flex items-center gap-2 text-body-s">
            <Swatch category={category} className="size-4 rounded-[4px]" />
            {categoryStyle[category].label}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_640px]">
          {isWeek ? (
            <WeekView
              monday={params.week}
              today={today}
              events={events}
              timeZone={timeZone}
              selectedId={selected?.id ?? null}
              onSelect={select}
            />
          ) : (
            <ListView
              events={events}
              today={today}
              timeZone={timeZone}
              selectedId={selected?.id ?? null}
              onSelect={select}
            />
          )}
        </div>

        <aside
          aria-label={agendaCopy.panel}
          className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 rounded-m bg-gray-300 p-6"
        >
          {selected ? (
            <EventDetails
              event={selected}
              timeZone={timeZone}
              ics={ics(selected)}
              onHide={() => hide(selected)}
            />
          ) : (
            <p className="text-body-s">{agendaCopy.pickOne}</p>
          )}
          <p className="border-t border-gray-600 pt-4 text-body-xss">
            {upcomingText(data.upcoming)}
          </p>
        </aside>
      </div>
    </div>
  );
}

function NavButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-10 items-center justify-center rounded-m bg-gray-400 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Swatch({ category, className }: { category: BoardCategory; className: string }) {
  const style = categoryStyle[category];
  return (
    <span
      aria-hidden="true"
      className={cx("flex-none border", style.fill, style.border, className)}
    />
  );
}

// ─── Week (req. 47) ─────────────────────────────────────────────────────────

function WeekView({
  monday,
  today,
  events,
  timeZone,
  selectedId,
  onSelect,
}: {
  monday: string;
  today: string;
  events: AgendaEvent[];
  timeZone: string;
  selectedId: string | null;
  onSelect: (event: AgendaEvent) => void;
}) {
  const days = weekDays(monday);
  const hours = hourRange(events, days, timeZone);
  const height = (hours.to - hours.from) * HOUR_HEIGHT;
  const columns = "grid grid-cols-[56px_repeat(7,minmax(0,1fr))]";

  return (
    <div className="overflow-x-auto rounded-m bg-white shadow-card">
      <div className="min-w-[640px]">
        <div className={cx(columns, "border-b border-gray-600")}>
          <span aria-hidden="true" />
          {days.map((day) => {
            const isToday = day === today;
            return (
              <div key={day} className="flex flex-col items-center gap-1 px-1 py-3">
                <span className="text-body-xss font-medium">{weekdayShort(day)}</span>
                <span
                  className={cx(
                    "flex size-8 items-center justify-center rounded-full text-button-m leading-none",
                    isToday && "bg-black text-white",
                  )}
                  aria-current={isToday ? "date" : undefined}
                >
                  {Number(day.slice(8, 10))}
                </span>
              </div>
            );
          })}
        </div>

        <div className={cx(columns, "min-h-11 border-b border-gray-600")}>
          <span className="pt-2 pr-2 text-right text-body-xss">{agendaCopy.allDay}</span>
          {days.map((day) => (
            <div
              key={day}
              role="group"
              aria-label={`${dayLabel(day)}, ${agendaCopy.allDay.toLowerCase()}`}
              className={cx(
                "flex flex-col gap-1 border-l border-gray-400 px-0.5 py-1",
                day === today && "bg-primary/5",
              )}
            >
              {events
                .filter((e) => e.allDay && eventOnDay(e, day, timeZone))
                .map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => onSelect(event)}
                    className={cx(
                      "min-h-7 w-full overflow-hidden rounded-[6px] px-1.5 py-1 text-left text-body-xss leading-[1.3] font-bold",
                      categoryStyle[event.category].fill,
                      event.id === selectedId
                        ? "border-2 border-black"
                        : cx("border", categoryStyle[event.category].border),
                    )}
                  >
                    {/* Named by its content, "Título, Sáb 12/12, dia todo" (req. 47,
                        WCAG 2.5.3): the day is for screen readers only. */}
                    {event.title}
                    <span className="sr-only">, {whenLabel(event, timeZone)}</span>
                  </button>
                ))}
            </div>
          ))}
        </div>

        <div className={columns}>
          <div aria-hidden="true" className="relative" style={{ height }}>
            {Array.from({ length: hours.to - hours.from }, (_, i) => (
              <span
                key={i}
                className="absolute right-2 text-body-xss"
                style={{ top: i * HOUR_HEIGHT + 2 }}
              >
                {pad(hours.from + i)}:00
              </span>
            ))}
          </div>
          {days.map((day) => (
            <div
              key={day}
              role="group"
              aria-label={dayLabel(day)}
              className={cx("relative border-l border-gray-400", day === today && "bg-primary/5")}
              style={{
                height,
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_HEIGHT - 1}px, var(--color-gray-400) ${HOUR_HEIGHT - 1}px, var(--color-gray-400) ${HOUR_HEIGHT}px)`,
              }}
            >
              {placeDay(events, day, timeZone, hours).map(
                ({ event, top, height: h, column, columns: n }) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => onSelect(event)}
                    className={cx(
                      "absolute overflow-hidden rounded-[8px] px-1.5 py-1 text-left text-body-xss leading-[1.3] shadow-card",
                      categoryStyle[event.category].fill,
                      event.id === selectedId
                        ? "z-10 border-2 border-black"
                        : cx("border", categoryStyle[event.category].border),
                    )}
                    style={{
                      top: (top / 60) * HOUR_HEIGHT + 2,
                      height: (h / 60) * HOUR_HEIGHT - 4,
                      left: `calc(${(column / n) * 100}% + 3px)`,
                      width: `calc(${100 / n}% - 6px)`,
                    }}
                  >
                    {/* Named by its content, "Título, Qui 10/12, 10:00–11:30" (req. 47), so
                        the visible text is part of the name (WCAG 2.5.3). */}
                    <span className="block font-bold">{event.title}</span>
                    <span className="sr-only">, {dayLabel(day)},</span>{" "}
                    <span className="block">{timeRange(event, timeZone)}</span>
                  </button>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {events.length === 0 && (
        <p className="border-t border-gray-600 px-4 py-3 text-body-s">{agendaCopy.emptyWeek}</p>
      )}
    </div>
  );
}

// ─── List (req. 48) ─────────────────────────────────────────────────────────

function ListView({
  events,
  today,
  timeZone,
  selectedId,
  onSelect,
}: {
  events: AgendaEvent[];
  today: string;
  timeZone: string;
  selectedId: string | null;
  onSelect: (event: AgendaEvent) => void;
}) {
  const groups = listGroups(events, today, timeZone);
  if (groups.length === 0) return <p className="text-body-m">{agendaCopy.emptyList}</p>;
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.label} className="flex flex-col gap-2">
          <h3 className="text-body-s font-bold">{group.label}</h3>
          <ul className="flex flex-col gap-2">
            {group.events.map((event) => (
              <li key={event.id}>
                {/* Named by its visible text, "Qui 17/12 · 10:00 Título Pessoas" (WCAG 2.5.3). */}
                <button
                  type="button"
                  onClick={() => onSelect(event)}
                  className={cx(
                    "flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-m bg-white px-4 py-2 text-left shadow-card",
                    event.id === selectedId ? "border-2 border-black" : "border border-gray-400",
                  )}
                >
                  <Swatch category={event.category} className="size-3 rounded-[3px]" />
                  <span className="w-32 flex-none text-body-s font-bold">
                    {listWhen(event, timeZone)}
                  </span>{" "}
                  <span className="min-w-0 flex-grow text-body-m font-medium">{event.title}</span>
                  {event.participants.length > 0 && (
                    <>
                      {" "}
                      <span className="flex-none text-body-s">
                        {namesLabel(event.participants)}
                      </span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ─── Detail panel (req. 49) ─────────────────────────────────────────────────

function EventDetails({
  event,
  timeZone,
  ics,
  onHide,
}: {
  event: AgendaEvent;
  timeZone: string;
  ics: IcsLink;
  onHide: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const style = categoryStyle[event.category];
  const rows: [string, string][] = [
    ["Quando", detailWhen(event, timeZone)],
    ["Onde", event.location ?? "—"],
    ["Quem", namesLabel(event.participants) || "—"],
  ];
  return (
    <>
      <span
        className={cx(
          "self-start rounded-m border px-3 py-1 text-body-xss font-bold",
          style.fill,
          style.border,
        )}
      >
        {statusLabel[event.status]}
      </span>
      <h2 className="text-content-l">{event.title}</h2>
      <dl className="flex flex-col gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-3">
            <dt className="w-14 flex-none text-body-s">{label}</dt>
            <dd className="min-w-0 text-body-s font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 rounded-m bg-white p-4">
        <span className="text-body-xss font-medium">{agendaCopy.from}</span>
        <Link
          href={routes.conversation(event.threadId)}
          className="text-body-s font-bold underline"
        >
          {event.subject || "(sem assunto)"}
        </Link>
        <span className="text-body-s">{event.reason}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={ics.href}
          download={ics.fileName ?? true}
          className="flex h-11 items-center rounded-m bg-black px-4 text-body-s font-bold text-white no-underline"
        >
          {agendaCopy.download}
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onHide();
            } finally {
              setBusy(false);
            }
          }}
          className="h-11 rounded-m bg-gray-400 px-4 text-body-s font-bold disabled:opacity-60"
        >
          {agendaCopy.notAnEvent}
        </button>
      </div>
    </>
  );
}
