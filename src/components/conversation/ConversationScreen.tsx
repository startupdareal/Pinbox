import Link from "next/link";
import type { ReactNode } from "react";
import {
  awaitingCopy,
  awaitingTag,
  conversationAwaitingCopy,
  conversationSentLine,
  resolvedAwaitingTag,
} from "@/lib/awaiting-copy";
import { waitingSince } from "@/lib/awaiting";
import { conversationDetails, noteCopy, noteTag } from "@/lib/copy";
import { cx } from "@/lib/cx";
import {
  formatAgoInline,
  formatDateRange,
  formatDayMonth,
  formatDueDate,
  initials,
} from "@/lib/format";
import { routes } from "@/lib/routes";
import type { ConversationData } from "@/server/queries/conversation";
import { categoryTagTone } from "../board/Note";
import { HourglassIcon } from "../icons";
import { Tag, type TagTone } from "../ui/Tag";

// The conversation page's header and main column (PRD req. 32, 33, 35; task 7.2), as on
// the design's "Resumo da conversa" screen. Sections with nothing in them are left out.
//
// v5 (PRD 0005 req. 31, D118): an "Aguardando resposta" thread gets the state tag, a dashed
// box with when it was sent, what the user waits for and "Cobrar", and "O que você pediu".

export const conversationCopy = {
  pageTitle: "Resumo da conversa",
  backToBoard: "Voltar ao quadro",
  backToSkipped: "Voltar aos ignorados",
  inShort: "Em resumo",
  waitingOnYou: "Esperando por você",
  keyDates: "Datas importantes",
  timeline: "Como a conversa foi",
  you: "Você",
  notFoundTitle: "Conversa não encontrada",
  notFoundText: "Esta conversa não existe ou não está na sua caixa.",
} as const;

/** "Pedido em 08/12.": when the user was asked. */
export function askedOn(date: string): string {
  return `Pedido em ${formatDueDate(new Date(`${date}T00:00:00Z`))}.`;
}

/** A date-only value from the analysis ("2026-12-12") as "12/12". */
const dayMonth = (date: string) => formatDueDate(new Date(`${date}T00:00:00Z`));

function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="h-6 w-1 rounded-full bg-secondary" />
      <h2 id={id} className="font-display text-heading-h6">
        {children}
      </h2>
    </div>
  );
}

function Avatar({ label, you }: { label: string; you: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "flex size-9 flex-none items-center justify-center rounded-full text-body-xss font-bold",
        you ? "bg-primary" : "bg-gray-500",
      )}
    >
      {label}
    </span>
  );
}

export type ConversationScreenProps = {
  conversation: ConversationData;
  timeZone: string;
  /** ISO time the page was made, so server and browser agree on "há 2 h". */
  now: string;
  /** The side column (7.3). */
  aside?: ReactNode;
  /** "Cobrar" and its dialog on an open Aguardando thread (a client component). */
  nudge?: ReactNode;
};

/** The header tag of an Aguardando thread (PRD 0005 req. 11). */
function awaitingHeaderTag(
  awaiting: NonNullable<ConversationData["awaiting"]>,
  now: Date,
  timeZone: string,
): { text: string; tone: TagTone; className?: string } {
  const bordered = { tone: "white" as const, className: "border border-black" };
  if (!awaiting.state) return { text: resolvedAwaitingTag(awaiting.outcome), ...bordered };
  const since = waitingSince({
    sentAt: new Date(awaiting.sentAt),
    lastNudgeAt: awaiting.lastNudgeAt ? new Date(awaiting.lastNudgeAt) : null,
  });
  const text = awaitingTag(awaiting.state, since, now, timeZone);
  if (awaiting.state === "DUE") return { text, tone: "orange" };
  if (awaiting.state === "UNDELIVERED") return { text, tone: "error" };
  return { text, ...bordered };
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);

export function ConversationScreen({
  conversation: c,
  timeZone,
  now,
  aside,
  nudge,
}: ConversationScreenProps) {
  const at = new Date(now);
  const skipped = c.category === "SKIPPED";
  const details = conversationDetails({
    messages: c.messageCount,
    // The user is in every conversation, as in the design's "3 pessoas".
    people: c.people.length + 1,
    range: formatDateRange(new Date(c.firstMessageAt), new Date(c.lastMessageAt), timeZone, at),
    lastMessage: formatAgoInline(new Date(c.lastMessageAt), at, timeZone),
  });
  const dueDate = c.dueDate ? new Date(`${c.dueDate}T00:00:00Z`) : null;
  const awaiting = c.awaiting;
  const tag = awaiting
    ? awaitingHeaderTag(awaiting, at, timeZone)
    : {
        text: noteTag({ category: c.category, dueDate, actionKind: c.actionKind }),
        tone: categoryTagTone[c.category],
      };

  return (
    <div className="flex w-full flex-col gap-8">
      <Link
        href={skipped ? routes.skipped : routes.board}
        className="inline-flex min-h-11 items-center self-start text-body-s font-bold"
      >
        <span aria-hidden="true">← </span>
        {skipped ? conversationCopy.backToSkipped : conversationCopy.backToBoard}
      </Link>

      <header className="flex flex-col gap-2">
        <Tag tone={tag.tone} className={cx("self-start", "className" in tag && tag.className)}>
          {tag.text}
        </Tag>
        <h1 className="text-heading-h4 break-words">{c.title}</h1>
        <p className="text-body-s font-medium">{details}</p>
      </header>

      {awaiting && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-m border-2 border-dashed border-black py-4 pr-4 pl-6">
          <div className="flex min-w-0 items-center gap-3">
            <HourglassIcon aria-hidden="true" className="flex-none" />
            <div className="flex min-w-0 flex-col">
              <span className="text-body-m font-bold">
                {conversationSentLine(
                  {
                    state: awaiting.state,
                    sentAt: new Date(awaiting.sentAt),
                    nudgesInThread: awaiting.nudgesInThread,
                    nudgesOffChannel: awaiting.nudgesOffChannel,
                  },
                  at,
                  timeZone,
                )}
              </span>
              <span className="text-body-s">{awaitingCopy.waitingFor(awaiting.waitFor)}</span>
            </div>
          </div>
          {awaiting.state && awaiting.state !== "UNDELIVERED" && nudge}
        </div>
      )}

      <div className="flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-10">
          <section
            aria-labelledby="in-short"
            className={cx(
              "flex flex-col gap-2 rounded-m p-6",
              c.failed || awaiting ? "bg-gray-400" : "bg-primary",
            )}
          >
            <h2 id="in-short" className="font-display text-content-s">
              {c.failed ? noteCopy.summaryFailed : conversationCopy.inShort}
            </h2>
            <p className="text-body-l">{c.summary}</p>
            {c.task && (
              <p className="text-body-m">
                <strong>{noteCopy.todo}</strong> {c.task}
              </p>
            )}
          </section>

          {awaiting && (
            <section aria-labelledby="asked" className="flex flex-col gap-4">
              <SectionHeading id="asked">{conversationAwaitingCopy.asked}</SectionHeading>
              <ul className="flex flex-col gap-2">
                <li className="flex flex-col gap-1 rounded-m bg-gray-400 px-6 py-4">
                  <span className="text-body-m font-bold">{capitalize(awaiting.waitFor)}</span>
                  <span className="text-body-s">
                    {conversationAwaitingCopy.askedOn(
                      formatDayMonth(new Date(awaiting.sentAt), timeZone, at),
                    )}
                  </span>
                </li>
              </ul>
            </section>
          )}

          {c.waitingOnYou.length > 0 && (
            <section aria-labelledby="waiting" className="flex flex-col gap-4">
              <SectionHeading id="waiting">{conversationCopy.waitingOnYou}</SectionHeading>
              <ul className="flex flex-col gap-2">
                {c.waitingOnYou.map((item, i) => (
                  <li key={i} className="flex flex-col gap-1 rounded-m bg-gray-400 px-6 py-4">
                    <span className="text-body-m font-bold">{item.text}</span>
                    {item.askedOn && <span className="text-body-s">{askedOn(item.askedOn)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {c.keyDates.length > 0 && (
            <section aria-labelledby="key-dates" className="flex flex-col gap-4">
              <SectionHeading id="key-dates">{conversationCopy.keyDates}</SectionHeading>
              <dl className="flex flex-col">
                {c.keyDates.map((d, i) => (
                  <div key={i} className="flex gap-6 border-b border-gray-600 py-3 last:border-b-0">
                    <dt className="w-24 flex-none text-body-m font-bold">
                      <time dateTime={d.date}>{dayMonth(d.date)}</time>
                    </dt>
                    <dd className="text-body-m">{d.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {c.timeline.length > 0 && (
            <section aria-labelledby="timeline" className="flex flex-col gap-4">
              <SectionHeading id="timeline">{conversationCopy.timeline}</SectionHeading>
              <ol className="flex flex-col gap-4">
                {c.timeline.map((t, i) => {
                  const name = t.fromUser ? conversationCopy.you : t.from;
                  return (
                    <li key={i} className="flex items-start gap-4">
                      <Avatar label={t.fromUser ? "VC" : initials(t.from)} you={t.fromUser} />
                      <div className="flex min-w-0 flex-col">
                        <span className="text-body-s font-bold">
                          {name} · <time dateTime={t.date}>{dayMonth(t.date)}</time>
                        </span>
                        <span className="text-body-m break-words">{t.gist}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>

        {aside && <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-6">{aside}</aside>}
      </div>
    </div>
  );
}
