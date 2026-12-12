import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { NoteCategory } from "@/generated/prisma/enums";
import type { BoardNote } from "@/lib/board";
import { noteCopy, noteTag, threadSize } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { formatRelative, initials } from "@/lib/format";
import { routes } from "@/lib/routes";
import { Tag, type TagTone } from "@/components/ui/Tag";

// A sticky note on the board (PRD req. 25; task 6.2), as on the design's Board screen:
// category color and tag, relative time, title, summary, the "A fazer:" line for Needs
// action, the sender with initials and company, and the thread size.
//
// v2 (PRD 0002 req. 10–11): the title is a link whose clickable area covers the whole
// card (a stretched link), so "Ler resumo" is gone; the footer holds the card's buttons
// (check and thumbs-down, or "Reabrir"), which sit above that area.

type Style = { note: string; tag: TagTone; avatar: string };

const styles: Record<BoardNote["category"], Style> = {
  NEEDS_REPLY: { note: "bg-note-reply", tag: "black", avatar: "bg-white" },
  NEEDS_ACTION: { note: "bg-note-action", tag: "lime", avatar: "bg-gray-400" },
  DEADLINE: { note: "bg-note-deadline", tag: "orange", avatar: "bg-white" },
  GOOD_TO_KNOW: { note: "bg-note-fyi", tag: "white", avatar: "bg-white" },
};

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
};

export function Note({ note, now, timeZone, tilt, actions }: NoteProps) {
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
