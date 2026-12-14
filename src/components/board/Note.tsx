import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { NoteCategory } from "@/generated/prisma/enums";
import type { BoardAwaiting, BoardNote } from "@/lib/board";
import { waitingSince } from "@/lib/awaiting";
import {
  awaitingCopy,
  awaitingTag,
  nudgeCountLine,
  recipientLine,
  resolvedAwaitingTag,
  sentLine,
} from "@/lib/awaiting-copy";
import { noteCopy, noteTag, threadSize } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { formatDayMonth, formatRelative, initials } from "@/lib/format";
import { routes } from "@/lib/routes";
import { Tag, type TagTone } from "@/components/ui/Tag";
import { lockedCopy, type Contact } from "@/lib/features";
import { UpgradeLink } from "../features/UpgradeLink";
import { HourglassIcon, LockIcon } from "../icons";

// A sticky note on the board (PRD req. 25; task 6.2), as on the design's Board screen:
// category color and tag, relative time, title, summary, the "A fazer:" line for Needs
// action, the sender with initials and company, and the thread size.
//
// v2 (PRD 0002 req. 10–11): the title is a link whose clickable area covers the whole
// card (a stretched link), so "Ler resumo" is gone; the footer holds the card's buttons
// (check and thumbs-down, or "Reabrir"), which sit above that area.
//
// v5 (PRD 0005 req. 25): an "Aguardando resposta" post-it is white with a dashed border.
// Its tag is the state (req. 11), the date is when the user sent or last followed up, a
// strip says what they wait for, "Cobrar" opens the dialog, and the footer names the
// recipient and the follow-ups.

type Style = { note: string; tag: TagTone; avatar: string };

const styles: Record<BoardNote["category"], Style> = {
  NEEDS_REPLY: { note: "bg-note-reply", tag: "black", avatar: "bg-white" },
  NEEDS_ACTION: { note: "bg-note-action", tag: "lime", avatar: "bg-gray-400" },
  DEADLINE: { note: "bg-note-deadline", tag: "orange", avatar: "bg-white" },
  GOOD_TO_KNOW: { note: "bg-note-fyi", tag: "white", avatar: "bg-white" },
  AWAITING_REPLY: {
    note: "bg-white border-2 border-dashed border-black",
    tag: "white",
    avatar: "bg-gray-400",
  },
};

/** The Aguardando post-it's tag (req. 11): white with a border, orange, or red. */
function awaitingTagStyle(awaiting: BoardAwaiting): { tone: TagTone; className?: string } {
  if (awaiting.state === "DUE") return { tone: "orange" };
  if (awaiting.state === "UNDELIVERED") return { tone: "error" };
  return { tone: "white", className: "border border-black" };
}

/**
 * The card buttons' background (req. 11): white on lime, cream and gray notes, #F3F3F3
 * on white (Needs action) ones. The same as the avatar's.
 */
export function noteButtonTone(category: BoardNote["category"]): string {
  return styles[category].avatar;
}

/** The category tag's tone, shared with the conversation page (7.2). */
export const categoryTagTone: Record<NoteCategory, TagTone> = {
  NEEDS_REPLY: "black",
  NEEDS_ACTION: "lime",
  DEADLINE: "orange",
  GOOD_TO_KNOW: "white",
  SKIPPED: "gray",
  AWAITING_REPLY: "white",
};

/** Largest tilt either way, in degrees; the design's notes lean up to 0.9°. */
export const MAX_TILT = 0.9;

/**
 * The note's angle, from its thread ID (D14): the same on every render, different
 * between neighbours. One decimal, from -0.9° to 0.9°, never flat.
 */
export function noteTilt(threadId: string): number {
  let hash = 2166136261; // FNV-1a
  for (let i = 0; i < threadId.length; i++) {
    hash ^= threadId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const step = ((hash >>> 0) % 9) + 1; // 1..9
  const sign = (hash >>> 4) % 2 === 0 ? 1 : -1;
  return (sign * step) / 10;
}

/** "Dana Reyes · Northwind"; the address when there is no name. */
export function senderLine(sender: BoardNote["sender"]): string {
  const name = sender.name?.trim() || sender.email;
  return sender.company ? `${name} · ${sender.company}` : name;
}

export type NoteProps = {
  note: BoardNote;
  /** For the relative time. Passed in so server and browser agree. */
  now: Date;
  timeZone: string;
  /** Settings → Aparência → "Inclinar post-its" (D14). Resolved notes never tilt. */
  tilt: boolean;
  /** The footer's buttons, after the sender (req. 11, 13). */
  actions?: ReactNode;
  /** "Cobrar" on an open Aguardando post-it (PRD 0005 req. 27). Without it, no button. */
  onNudge?: () => void;
  /**
   * "Cobrança de resposta" is off (PRD 0010 req. 9): Aguardando post-its render locked,
   * with "Assine agora" going to this contact.
   */
  nudgeLocked?: Contact;
};

export function Note(props: NoteProps) {
  const { note } = props;
  if (note.category === "AWAITING_REPLY" && note.awaiting) {
    if (props.nudgeLocked) {
      return <LockedAwaitingNote {...props} awaiting={note.awaiting} contact={props.nudgeLocked} />;
    }
    return <AwaitingNote {...props} awaiting={note.awaiting} />;
  }
  return <IncomingNote {...props} />;
}

function IncomingNote({ note, now, timeZone, tilt, actions }: NoteProps) {
  const style = styles[note.category];
  const titleId = `note-${note.id}-title`;
  const dueDate = note.dueDate ? new Date(`${note.dueDate}T00:00:00Z`) : null;
  const lastMessage = new Date(note.sortAt);
  const angle = tilt && !note.resolved ? noteTilt(note.threadId) : 0;

  return (
    <article
      aria-labelledby={titleId}
      data-category={note.category}
      style={{ "--note-tilt": `${angle}deg` } as CSSProperties}
      className={cx(
        "relative flex min-h-[300px] flex-col gap-4 rounded-m p-6",
        "rotate-(--note-tilt) motion-reduce:rotate-0",
        // The stretched link: hover lifts the card, keyboard focus outlines it (req. 10).
        "shadow-card transition-shadow duration-200 hover:shadow-note-hover",
        "has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-black",
        note.resolved && "opacity-85",
        style.note,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Tag tone={style.tag}>
          {noteTag({ category: note.category, dueDate, actionKind: note.actionKind })}
        </Tag>
        <div className="flex items-center gap-2">
          <time dateTime={note.sortAt} className="text-body-s whitespace-nowrap">
            {formatRelative(lastMessage, now, timeZone)}
          </time>
        </div>
      </div>

      <h3 id={titleId} className="font-display text-content-m">
        <Link
          href={routes.conversation(note.threadId)}
          className="no-underline outline-none after:absolute after:inset-0 after:rounded-m after:content-['']"
        >
          {note.title}
        </Link>
      </h3>
      <p className="grow text-body-s">{note.failed ? noteCopy.summaryFailed : note.summary}</p>

      {note.category === "NEEDS_ACTION" && note.task ? (
        <p className="flex items-center gap-2 rounded-m bg-primary px-3 py-2 text-body-s font-semibold">
          <TaskIcon />
          <span>
            {noteCopy.todo} {note.task}
          </span>
        </p>
      ) : null}

      <div className="flex items-center gap-2 border-t border-black/14 pt-4">
        <span
          aria-hidden="true"
          className={cx(
            "flex size-9 flex-none items-center justify-center rounded-full text-[13px] font-bold",
            style.avatar,
          )}
        >
          {initials(note.sender.name, note.sender.email)}
        </span>
        <div className="flex min-w-0 grow flex-col">
          <span className="truncate text-body-s font-semibold">{senderLine(note.sender)}</span>
          <span className="text-body-xss">{threadSize(note.messageCount)}</span>
        </div>
        {/* Above the stretched link, so they stay clickable. */}
        {actions && (
          <div className="relative z-10 flex flex-none items-center gap-2">{actions}</div>
        )}
      </div>
    </article>
  );
}

function TaskIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h4" />
    </svg>
  );
}

/** PRD 0005 req. 25: the post-it for an email the user sent and is waiting on. */
function AwaitingNote({
  note,
  now,
  timeZone,
  tilt,
  actions,
  onNudge,
  awaiting,
}: NoteProps & { awaiting: BoardAwaiting }) {
  const titleId = `note-${note.id}-title`;
  const angle = tilt && !note.resolved ? noteTilt(note.threadId) : 0;
  const sentAt = new Date(awaiting.sentAt);
  const lastNudgeAt = awaiting.lastNudgeAt ? new Date(awaiting.lastNudgeAt) : null;
  const since = waitingSince({ sentAt, lastNudgeAt });
  const tag = awaiting.state
    ? awaitingTag(awaiting.state, since, now, timeZone)
    : resolvedAwaitingTag(awaiting.outcome);
  const tagStyle = awaiting.state
    ? awaitingTagStyle(awaiting)
    : { tone: "white" as const, className: "border border-black" };
  const bounced = awaiting.state === "UNDELIVERED";
  // Hidden once bounced and in Resolvidos (req. 25).
  const canNudge = !note.resolved && !bounced && onNudge;

  return (
    <article
      aria-labelledby={titleId}
      data-category={note.category}
      data-state={awaiting.state ?? "RESOLVED"}
      style={{ "--note-tilt": `${angle}deg` } as CSSProperties}
      className={cx(
        "relative flex min-h-[300px] flex-col gap-4 rounded-m p-6",
        "rotate-(--note-tilt) motion-reduce:rotate-0",
        "shadow-card transition-shadow duration-200 hover:shadow-note-hover",
        "has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-black",
        note.resolved && "opacity-85",
        styles.AWAITING_REPLY.note,
      )}
    >
      {/* The tag and the date wrap on narrow cards: "Sem resposta há N dias" is long. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Tag tone={tagStyle.tone} className={tagStyle.className}>
          {tag}
        </Tag>
        <time
          dateTime={(lastNudgeAt ?? sentAt).toISOString()}
          className="text-body-s whitespace-nowrap"
        >
          {sentLine(sentAt, lastNudgeAt, now, timeZone)}
        </time>
      </div>

      <h3 id={titleId} className="font-display text-content-m">
        <Link
          href={routes.conversation(note.threadId)}
          className="no-underline outline-none after:absolute after:inset-0 after:rounded-m after:content-['']"
        >
          {note.title}
        </Link>
      </h3>
      <p className="line-clamp-2 grow text-body-s">{note.summary}</p>

      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-2 rounded-m bg-gray-400 px-3 py-2 text-body-s font-semibold">
          <HourglassIcon aria-hidden="true" className="flex-none" />
          <span>{bounced ? awaitingCopy.bounced : awaitingCopy.waitingFor(awaiting.waitFor)}</span>
        </p>
        {awaiting.autoReplyAt && !bounced && (
          <p className="text-body-s">
            {awaitingCopy.autoReply(formatDayMonth(new Date(awaiting.autoReplyAt), timeZone, now))}
          </p>
        )}
      </div>

      {canNudge && (
        <button
          type="button"
          data-note-action
          aria-haspopup="dialog"
          aria-label={awaitingCopy.nudgeLabel(note.title)}
          onClick={onNudge}
          className={cx(
            "relative z-10 h-11 w-full rounded-m text-body-s font-bold transition-colors duration-200",
            awaiting.state === "DUE"
              ? "bg-black text-white hover:bg-black/85"
              : "bg-gray-400 text-black hover:bg-gray-500",
          )}
        >
          {awaitingCopy.nudge}
        </button>
      )}

      <div className="flex items-center gap-2 border-t border-black/14 pt-4">
        <span
          aria-hidden="true"
          className="flex size-9 flex-none items-center justify-center rounded-full bg-gray-400 text-[13px] font-bold"
        >
          {initials(awaiting.recipient.name, awaiting.recipient.email)}
        </span>
        <div className="flex min-w-0 grow flex-col">
          <span className="truncate text-body-s font-semibold">
            {recipientLine(awaiting.recipient)}
          </span>
          <span className="text-body-xss">
            {nudgeCountLine(note.messageCount, awaiting.nudgesInThread, awaiting.nudgesOffChannel)}
          </span>
        </div>
        {actions && (
          <div className="relative z-10 flex flex-none items-center gap-2">{actions}</div>
        )}
      </div>
    </article>
  );
}

/**
 * An Aguardando post-it with "Cobrança de resposta" off (PRD 0010 req. 9–10, D247): the
 * same shell, its content blurred as plain text (no link, no buttons, hidden from screen
 * readers), and on top a note with the padlock, the label and "Assine agora".
 */
function LockedAwaitingNote({
  note,
  now,
  timeZone,
  tilt,
  awaiting,
  contact,
}: NoteProps & { awaiting: BoardAwaiting; contact: Contact }) {
  const labelId = `note-${note.id}-locked`;
  const angle = tilt && !note.resolved ? noteTilt(note.threadId) : 0;
  const sentAt = new Date(awaiting.sentAt);
  const lastNudgeAt = awaiting.lastNudgeAt ? new Date(awaiting.lastNudgeAt) : null;
  const since = waitingSince({ sentAt, lastNudgeAt });
  const tag = awaiting.state
    ? awaitingTag(awaiting.state, since, now, timeZone)
    : resolvedAwaitingTag(awaiting.outcome);
  const bounced = awaiting.state === "UNDELIVERED";

  return (
    <article
      aria-labelledby={labelId}
      data-category={note.category}
      data-locked=""
      style={{ "--note-tilt": `${angle}deg` } as CSSProperties}
      className={cx(
        "relative flex min-h-[300px] flex-col overflow-hidden rounded-m shadow-card",
        "rotate-(--note-tilt) motion-reduce:rotate-0",
        styles.AWAITING_REPLY.note,
      )}
    >
      {/* A copy, not the card: nothing in it can be reached by keyboard or pointer. */}
      <div
        aria-hidden="true"
        className="pointer-events-none flex grow flex-col gap-4 p-6 opacity-70 blur-[6px] select-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Tag tone="white" className="border border-black">
            {tag}
          </Tag>
          <span className="text-body-s whitespace-nowrap">
            {sentLine(sentAt, lastNudgeAt, now, timeZone)}
          </span>
        </div>
        <p className="font-display text-content-m">{note.title}</p>
        <p className="line-clamp-2 grow text-body-s">{note.summary}</p>
        <p className="flex items-center gap-2 rounded-m bg-gray-400 px-3 py-2 text-body-s font-semibold">
          <HourglassIcon className="flex-none" />
          <span>{bounced ? awaitingCopy.bounced : awaitingCopy.waitingFor(awaiting.waitFor)}</span>
        </p>
      </div>

      <div
        role="note"
        aria-labelledby={labelId}
        className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-white text-black shadow-card">
          <LockIcon size={22} />
        </span>
        <p
          id={labelId}
          className="rounded-full bg-white px-4 py-1.5 text-[15px] leading-normal font-bold text-black"
        >
          {lockedCopy.card}
        </p>
        <UpgradeLink contact={contact} />
      </div>
    </article>
  );
}
