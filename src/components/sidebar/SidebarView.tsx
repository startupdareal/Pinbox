import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { nav } from "@/lib/copy";
import { routes, sidebarSection, type SidebarSection } from "@/lib/routes";
import {
  BoardIcon,
  CalendarIcon,
  ContactsIcon,
  GearIcon,
  LockIcon,
  LogoMark,
  NoteIcon,
  PlusIcon,
} from "../icons";
import type { SuggestionActions } from "@/lib/board-suggestions";
import type { SyncStatusData } from "@/lib/sync-status";
import { LockedSuggestBoards, SuggestBoards } from "../suggestions/SuggestBoards";
import { SyncStatus } from "../sync/SyncStatus";
import { StatsLink } from "./StatsLink";
import { Tag } from "../ui/Tag";
import { iconButtonClasses } from "../ui/IconButton";

export type SidebarBoard = { id: string; name: string };

export type SidebarViewProps = {
  /** Current URL path, or null while it isn't known (prerendered fallback). */
  pathname: string | null;
  /** The connected Gmail address, or null while it loads. */
  email: string | null;
  boards: SidebarBoard[];
  /** Sync status for the inbox card (4.7), or null while it loads. */
  sync: SyncStatusData | null;
  /** "Sugerir quadros" shows only with a working AI connection (PRD 0008 req. 4, D199). */
  canSuggest?: boolean;
  /** The feature is off: the locked button, whatever `canSuggest` says (PRD 0010, D244). */
  suggestLocked?: boolean;
  /** "suporte" in the locked button's note links here when set (PRD 0010 req. 14). */
  supportEmail?: string | null;
  /** What the panel calls on the board; without them the button links to the board. */
  suggestions?: SuggestionActions | null;
};

function NavItem({
  href,
  current,
  icon,
  children,
}: {
  href: string;
  current: boolean;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cx(
        "flex min-h-12 items-center gap-3 rounded-m pr-4 text-body-m text-black no-underline",
        // Active: white fill, bold, 4 px orange bar (PRD req. 66). Inactive items are
        // indented by the bar's width so the icons line up.
        current ? "bg-white pl-4 font-bold" : "pl-8 font-medium hover:bg-white/60",
      )}
    >
      {current && (
        <span aria-hidden="true" className="h-6 w-1 flex-none rounded-full bg-secondary" />
      )}
      <span className="flex-none">{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </Link>
  );
}

/**
 * The sidebar on every signed-in screen (PRD req. 65). Pure markup: the current item
 * comes from `pathname`, so tests and the prerendered fallback can render it directly.
 */
export function SidebarView({
  pathname,
  email,
  boards,
  sync,
  canSuggest = false,
  suggestLocked = false,
  supportEmail = null,
  suggestions = null,
}: SidebarViewProps) {
  const section: SidebarSection = pathname ? sidebarSection(pathname) : { kind: "none" };
  const onSettings = section.kind === "settings";
  const onStats = section.kind === "stats";
  const onNewBoard = section.kind === "new-board";
  // The panel opens on the main board itself; anywhere else the button is a link (req. 2–3).
  const onMainBoard = pathname !== null && pathname === routes.board;

  return (
    <nav
      aria-label={nav.main}
      className={cx(
        "flex flex-col gap-6 bg-gray-300 px-6 py-6 nav:gap-10 nav:py-8",
        // Beside the content from 800 px up, stacked above it below (PRD req. 67). Stacked,
        // the spacing is tighter so the page starts sooner on a phone (10.7).
        "nav:sticky nav:top-0 nav:h-screen nav:w-[280px] nav:flex-none nav:overflow-y-auto",
        // A thin scrollbar when it scrolls (the suggestions panel open): a classic 15 px one
        // would wrap "Sugerir quadros" onto two lines at 280 px (PRD 0008 §6).
        "[scrollbar-width:thin]",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Link
          href={routes.board}
          className="flex min-h-11 items-center gap-2 text-heading-h6 text-black no-underline"
        >
          <LogoMark />
          <span className="font-display">Pinbox</span>
        </Link>
        <div className="flex gap-1">
          <StatsLink current={onStats} />
          <Link
            href={routes.settings}
            aria-label={nav.settings}
            title={nav.settings}
            aria-current={onSettings ? "page" : undefined}
            className={iconButtonClasses(onSettings ? "lime" : "white")}
          >
            <GearIcon size={22} />
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <NavItem href={routes.board} current={section.kind === "board"} icon={<BoardIcon />}>
          {nav.board}
        </NavItem>
        <NavItem
          href={routes.contacts}
          current={section.kind === "contacts"}
          icon={<ContactsIcon />}
        >
          {nav.contacts}
        </NavItem>
        <NavItem href={routes.agenda} current={section.kind === "agenda"} icon={<CalendarIcon />}>
          {nav.agenda}
        </NavItem>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 pl-4">
          <span className="text-body-xss font-bold">{nav.myBoards}</span>
          <Link
            href={routes.newBoard}
            aria-label={nav.createBoard}
            title={nav.createBoard}
            className={iconButtonClasses("lime")}
          >
            <PlusIcon />
          </Link>
        </div>
        {boards.length === 0 && !onNewBoard ? (
          <p className="px-4 text-body-xss">{nav.myBoardsHint}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {boards.map((board) => (
              <li key={board.id}>
                <NavItem
                  href={routes.customBoard(board.id)}
                  current={section.kind === "custom-board" && section.boardId === board.id}
                  icon={<NoteIcon />}
                >
                  {board.name}
                </NavItem>
              </li>
            ))}
            {onNewBoard && (
              // The board being created, as in the design's "Novo quadro" screen.
              <li>
                <NavItem href={routes.newBoard} current icon={<NoteIcon />}>
                  Novo quadro
                </NavItem>
              </li>
            )}
          </ul>
        )}
        {suggestLocked ? (
          <div className="flex flex-col gap-2">
            <LockedSuggestBoards supportEmail={supportEmail} />
          </div>
        ) : (
          canSuggest && (
            <div className="flex flex-col gap-2">
              <SuggestBoards actions={onMainBoard ? suggestions : null} />
            </div>
          )
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-m bg-white p-4 nav:mt-auto">
        <span className="text-body-xss font-medium">{nav.connectedInbox}</span>
        {email ? (
          <span className="text-body-s font-bold break-all">{email}</span>
        ) : (
          // Loading: a gray bar the size of an address, so the card doesn't jump.
          <span aria-hidden="true" className="h-5 w-4/5 animate-pulse rounded-full bg-gray-500" />
        )}
        <Tag tone="lime" className="self-start">
          <LockIcon size={14} />
          {nav.readOnly}
        </Tag>
        {/* The board shows it in its header, as in the design (6.3). */}
        {sync && pathname !== routes.board && <SyncStatus initial={sync} />}
      </div>
    </nav>
  );
}
