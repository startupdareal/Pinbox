"use client";

// The public demo (/demo/...): the app's real screens, on the made-up mailbox (world.ts)
// and the visitor's changes (store.ts), with the demo's actions (actions.ts). It renders
// only in the browser: the changes live in localStorage, and the server has no data.

import type { FeatureName } from "@/lib/features";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useMemo, useState, type ReactNode } from "react";
import { browser } from "react-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { KpisScreen } from "@/components/admin/KpisScreen";
import { UsersScreen } from "@/components/admin/users/UsersScreen";
import { AgendaScreen } from "@/components/agenda/AgendaScreen";
import { BoardScreen } from "@/components/board/BoardScreen";
import { DailySummaryCard } from "@/components/board/DailySummaryCard";
import { SkippedList } from "@/components/board/SkippedList";
import { SkippedStrip } from "@/components/board/SkippedStrip";
import { BoardActions } from "@/components/boards/BoardActions";
import { BoardBuilding } from "@/components/boards/BoardBuilding";
import { CustomBoardScreen } from "@/components/boards/CustomBoardScreen";
import { NewBoardScreen } from "@/components/boards/NewBoardScreen";
import { ContactsScreen } from "@/components/contacts/ContactsScreen";
import { ConversationAside } from "@/components/conversation/ConversationAside";
import { ConversationNudge } from "@/components/conversation/ConversationNudge";
import { ConversationScreen, conversationCopy } from "@/components/conversation/ConversationScreen";
import { AccountSection } from "@/components/settings/AccountSection";
import { AppearanceSection } from "@/components/settings/AppearanceSection";
import { LanguageRegionSection } from "@/components/settings/LanguageRegionSection";
import { LlmConnectionSection } from "@/components/settings/LlmConnectionSection";
import { NoteKindsSection } from "@/components/settings/NoteKindsSection";
import { ScheduleSection } from "@/components/settings/ScheduleSection";
import { ActiveSidebar } from "@/components/sidebar/ActiveSidebar";
import { StatsScreen } from "@/components/stats/StatsScreen";
import { Button, buttonClasses } from "@/components/ui/Button";
import { ToastProvider, useToast } from "@/components/ui/Toast";
import { adminCopy, adminUsersCopy } from "@/lib/admin-copy";
import { parseUsersQuery } from "@/lib/admin-users";
import { parseAgendaParams } from "@/lib/agenda";
import { filterFromParam, onBoardCount } from "@/lib/board";
import { pageTitle } from "@/lib/copy";
import { localDay } from "@/lib/local-day";
import { parseReadWindowParam } from "@/lib/read-window";
import { routes } from "@/lib/routes";
import { boardWeek, parseStatsPeriod, parseStatsTab } from "@/lib/stats";
import { knownTimeZones, timeZoneOptions } from "@/lib/time-zones";
import { parseAdminPeriod } from "@/server/admin/time";
import { buildIcs, icsFileName } from "@/server/calendar/ics";
import {
  demoAgendaActions,
  demoBoardActions,
  demoCreateBoard,
  demoNoteActions,
  demoNudgeActions,
  demoSaveConnection,
  demoSaveSettings,
  demoTestConnection,
  finishBuilds,
} from "./actions";
import {
  DEMO_STAFF_NAME,
  DEMO_USER_CAP,
  demoAccounts,
  demoMetrics,
  demoUserActions,
  demoUsersPage,
} from "./admin";
import { getWorld, resetState, useDemoState } from "./store";
import {
  agendaData,
  boardData,
  contactRows,
  conversation,
  customBoardNotes,
  skippedItems,
  statsData,
  syncStatus,
} from "./views";
import { demoCopy } from "./copy";
import { demoSuggestionActions } from "./suggestions";
import { DEMO_EMAIL } from "./world";

/** Boards deleted in this visit: their page shows nothing while the board page opens. */
const deletedBoards = new Set<string>();

/** The tab title the newest demo screen wants, kept by one observer for the whole page. */
let wantedTitle: string | null = null;
let titleObserver: MutationObserver | null = null;

/**
 * Next puts the page's own title back after a same-page navigation (?periodo=, a filter) or
 * a refresh, so the screen's title is put back whenever the <head> changes. One observer
 * and one wanted title: screens Next keeps mounted never fight over it.
 */
function keepTitle(title: string): () => void {
  wantedTitle = title;
  const apply = () => {
    if (wantedTitle !== null && document.title !== wantedTitle) document.title = wantedTitle;
  };
  apply();
  if (!titleObserver) {
    titleObserver = new MutationObserver(apply);
    titleObserver.observe(document.head, { subtree: true, childList: true, characterData: true });
  }
  return () => {
    if (wantedTitle === title) wantedTitle = null;
  };
}

/** Refreshes "now" every 30 s, so relative times and the reading window stay current. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * `params` is the page's own: Next keeps the previous page mounted but hidden after a
 * navigation, so each page renders its own path, never the address bar's.
 */
export function DemoApp({ params }: { params: Promise<{ path?: string[] }> }) {
  use(browser(demoCopy.loading));
  const { path: segments = [] } = use(params);
  return (
    <ToastProvider>
      <DemoShell path={`/${segments.map(decodeURIComponent).join("/")}`} />
    </ToastProvider>
  );
}

function DemoShell({ path }: { path: string }) {
  const state = useDemoState();
  const world = getWorld();
  const now = useNow();
  const router = useRouter();
  const toast = useToast();
  const search = useSearchParams();

  // /demo opens on the board.
  useEffect(() => {
    if (path === "/") router.replace(routes.board);
  }, [path, router]);

  // A board "builds" for a few seconds, then gets its name and notes.
  const nextBuild = state.boards
    .filter((b) => b.buildState === "BUILDING" && b.readyAt)
    .map((b) => new Date(b.readyAt!).getTime())
    .sort((a, b) => a - b)[0];
  useEffect(() => {
    if (nextBuild === undefined) return;
    const timer = setTimeout(() => finishBuilds(), Math.max(0, nextBuild - Date.now()));
    return () => clearTimeout(timer);
  }, [nextBuild]);

  // The staff area's two pages, in their own frame (AdminShell) as in the app.
  const adminPage = path === "/admin" || path === "/admin/usuarios";

  function reset() {
    resetState();
    deletedBoards.clear();
    toast.show({ message: demoCopy.resetDone });
    if (!adminPage) router.push(routes.board);
  }

  const query = useMemo(() => Object.fromEntries(search.entries()), [search]);
  const { title, screen } = adminPage
    ? renderAdminScreen(path, query, state.deletedAccounts, state.accountFeatures, now)
    : renderScreen(path, query, {
        world,
        state,
        now,
        onNavigate: (href) => router.push(href),
        onReset: reset,
      });

  useEffect(() => keepTitle(`${title} · ${demoCopy.label} · Pinbox`), [title]);

  if (adminPage) {
    return (
      <AdminShell staffName={DEMO_STAFF_NAME}>
        <DemoBanner onReset={reset} text={demoCopy.adminText} className="" />
        {screen}
      </AdminShell>
    );
  }

  return (
    <>
      <a
        href="#conteudo"
        className="sr-only rounded-m bg-primary font-bold focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-3"
      >
        Pular para o conteúdo
      </a>
      <div className="flex min-h-screen flex-col nav:flex-row">
        <ActiveSidebar
          email={DEMO_EMAIL}
          boards={[...state.boards]
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .map(({ id, name }) => ({ id, name }))}
          sync={syncStatus(world, state)}
          canSuggest={state.connection.status === "CONNECTED"}
          suggestions={demoSuggestionActions}
        />
        <main id="conteudo" tabIndex={-1} className="min-w-0 flex-1 p-6 outline-none nav:p-10">
          <DemoBanner onReset={reset} />
          {screen}
        </main>
      </div>
    </>
  );
}

function DemoBanner({
  onReset,
  text = demoCopy.text,
  className = "mb-8",
}: {
  onReset: () => void;
  text?: string;
  className?: string;
}) {
  return (
    <aside
      aria-label={demoCopy.label}
      className={`${className} flex flex-wrap items-center justify-between gap-4 rounded-m border-2 border-black bg-tertiary p-4`}
    >
      <p className="min-w-0 flex-[1_1_420px] text-body-s">
        <strong>{demoCopy.label}.</strong> {text}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="s" onClick={onReset}>
          {demoCopy.reset}
        </Button>
        {/* A full page load: leaving the demo also leaves its /demo links behind. */}
        <a href={routes.login} className={buttonClasses({ size: "s" })}>
          {demoCopy.signIn}
        </a>
      </div>
    </aside>
  );
}

/** /demo/admin and /demo/admin/usuarios, on the made-up accounts (admin.ts). */
function renderAdminScreen(
  path: string,
  query: Record<string, string>,
  deleted: readonly string[],
  switched: Readonly<Record<string, FeatureName[]>>,
  now: Date,
): { title: string; screen: ReactNode } {
  const accounts = demoAccounts(deleted, switched);
  if (path === "/admin") {
    return {
      title: `${adminCopy.kpis} · Admin`,
      screen: (
        <KpisScreen
          metrics={demoMetrics(accounts, parseAdminPeriod(query.periodo), now)}
          cap={DEMO_USER_CAP}
          oauthTesting={false}
        />
      ),
    };
  }
  const usersQuery = parseUsersQuery(query);
  return {
    title: `${adminUsersCopy.title} · Admin`,
    screen: (
      <UsersScreen
        data={demoUsersPage(accounts, usersQuery, now)}
        query={usersQuery}
        now={now}
        staffName={DEMO_STAFF_NAME}
        canDelete
        canEditFeatures
        actions={demoUserActions}
      />
    ),
  };
}

type ScreenContext = {
  world: ReturnType<typeof getWorld>;
  state: ReturnType<typeof useDemoState>;
  now: Date;
  onNavigate: (href: string) => void;
  onReset: () => void;
};

/** The demo's router: the app's paths under /demo, each with its page's props. */
function renderScreen(
  path: string,
  query: Record<string, string>,
  { world, state, now, onNavigate, onReset }: ScreenContext,
): { title: string; screen: ReactNode } {
  const timeZone = state.settings.timeZone;
  const segments = path.split("/").filter(Boolean);

  if (path === "/" || path === "/quadro") {
    const data = boardData(world, state, now, parseReadWindowParam(query.dias));
    const { summary, summaryTime, skippedByReason, ...board } = data;
    const skippedCount = Object.values(skippedByReason).reduce((sum, n) => sum + n, 0);
    return {
      title: pageTitle.board,
      screen: (
        <BoardScreen
          {...board}
          initialFilter={filterFromParam(query.filtro)}
          hasSummary={summary !== null}
          feedback={demoNoteActions}
          nudge={demoNudgeActions}
          skipped={<SkippedStrip byReason={skippedByReason} />}
          summary={
            <DailySummaryCard
              summary={summary}
              onBoard={onBoardCount(board.notes)}
              skipped={skippedCount}
              summaryTime={summaryTime}
              now={now}
              timeZone={timeZone}
              week={boardWeek(statsData(world, state, "7", now).overview)}
            />
          }
        />
      ),
    };
  }

  if (path === "/quadro/ignorados") {
    return {
      title: pageTitle.skipped,
      screen: (
        <SkippedList
          items={skippedItems(world, state, now)}
          timeZone={timeZone}
          now={now.toISOString()}
          moveToBoard={demoNoteActions.moveToBoard}
        />
      ),
    };
  }

  if (segments[0] === "conversa" && segments.length === 2) {
    const data = conversation(world, state, segments[1], now);
    if (!data) {
      return {
        title: conversationCopy.pageTitle,
        screen: (
          <NotFound title={conversationCopy.notFoundTitle} text={conversationCopy.notFoundText} />
        ),
      };
    }
    return {
      title: conversationCopy.pageTitle,
      screen: (
        <ConversationScreen
          conversation={data}
          timeZone={timeZone}
          now={now.toISOString()}
          aside={<ConversationAside conversation={data} />}
          nudge={
            data.awaiting && (
              <ConversationNudge
                target={{
                  id: data.awaiting.noteId,
                  title: data.title,
                  gmailUrl: data.awaiting.gmailUrl,
                }}
                due={data.awaiting.state === "DUE"}
                actions={demoNudgeActions}
              />
            )
          }
        />
      ),
    };
  }

  if (path === "/contatos") {
    return {
      title: pageTitle.contacts,
      screen: <ContactsScreen contacts={contactRows(world, state, now)} />,
    };
  }

  if (path === "/agenda") {
    const data = agendaData(world, state, parseAgendaParams(query, localDay(now, timeZone)), now);
    return {
      title: pageTitle.agenda,
      screen: (
        <AgendaScreen
          key={`${data.params.view}-${data.params.week}`}
          data={data}
          actions={demoAgendaActions}
          ics={(event) => {
            const body = buildIcs(
              {
                id: event.id,
                title: event.title,
                start: new Date(event.start),
                end: new Date(event.end),
                allDay: event.allDay,
                location: event.location,
                reason: event.reason,
              },
              {
                timeZone,
                conversationUrl: new URL(
                  routes.conversation(event.threadId),
                  window.location.origin,
                ).toString(),
                now,
              },
            );
            return {
              href: `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`,
              fileName: icsFileName(event.title),
            };
          }}
        />
      ),
    };
  }

  if (path === "/stats") {
    const period = parseStatsPeriod(query.periodo);
    return {
      title: pageTitle.stats,
      screen: (
        <StatsScreen
          key={period}
          period={period}
          initialTab={parseStatsTab(query.aba)}
          data={statsData(world, state, period, now)}
        />
      ),
    };
  }

  if (path === "/quadros/novo") {
    return {
      title: pageTitle.newBoard,
      screen: (
        <NewBoardScreen
          onBuild={async (goal) => {
            const result = await demoCreateBoard(goal);
            if (!result.ok) return { error: result.error };
            onNavigate(routes.customBoard(result.boardId));
          }}
        />
      ),
    };
  }

  if (segments[0] === "quadros" && segments.length === 2) {
    const board = state.boards.find((b) => b.id === segments[1]);
    const title = board?.name ?? "Quadro personalizado";
    if (!board) {
      return {
        title,
        screen: deletedBoards.has(segments[1]) ? null : (
          <NotFound title={demoCopy.notFoundTitle} text={demoCopy.boardNotFound} />
        ),
      };
    }
    if (board.buildState !== "READY") {
      return {
        title,
        screen: (
          <BoardBuilding
            key={board.id}
            boardId={board.id}
            goal={board.goal}
            failed={board.buildState === "FAILED"}
            onRetry={demoBoardActions.retry}
          />
        ),
      };
    }
    return {
      title,
      screen: (
        <CustomBoardScreen
          key={board.id}
          name={board.name}
          goal={board.goal}
          notes={customBoardNotes(world, state, board, now)}
          timeZone={timeZone}
          tilt={state.settings.tiltNotes}
          now={now.toISOString()}
          actions={
            <BoardActions
              boardId={board.id}
              name={board.name}
              goal={board.goal}
              actions={{
                editGoal: demoBoardActions.editGoal,
                rename: demoBoardActions.rename,
                // The server redirects to the board after deleting; the demo does the same.
                remove: async (boardId) => {
                  const result = await demoBoardActions.remove(boardId);
                  if (result.ok) {
                    deletedBoards.add(boardId);
                    onNavigate(routes.board);
                  }
                  return result;
                },
              }}
            />
          }
        />
      ),
    };
  }

  if (path === "/configuracoes") {
    const { settings, connection } = state;
    return {
      title: "Configurações",
      screen: (
        <div className="flex w-full max-w-[880px] flex-col gap-10">
          <header className="flex flex-col gap-2">
            <h1 className="text-heading-h4">Configurações</h1>
            <p className="text-body-m">
              Escolha o que vira post-it e com que frequência o seu quadro é atualizado.
            </p>
          </header>
          <AccountSection
            email={DEMO_EMAIL}
            status="ACTIVE"
            // Disconnecting the demo's Gmail starts the demo over.
            disconnectAction={async () => {
              onReset();
              return { ok: true };
            }}
          />
          <LlmConnectionSection
            saved={connection}
            testAction={demoTestConnection}
            saveAction={demoSaveConnection}
          />
          <NoteKindsSection
            values={{
              showNeedsReply: settings.showNeedsReply,
              showNeedsAction: settings.showNeedsAction,
              showDeadlines: settings.showDeadlines,
              showGoodToKnow: settings.showGoodToKnow,
              showNewsletters: settings.showNewsletters,
            }}
            awaiting={{
              showAwaitingReply: settings.showAwaitingReply,
              followUpAfterBusinessDays: settings.followUpAfterBusinessDays,
            }}
            saveAction={demoSaveSettings}
          />
          <ScheduleSection
            readWindowDays={settings.readWindowDays}
            syncFrequency={settings.syncFrequency}
            dailySummaryTime={settings.dailySummaryTime}
            saveAction={demoSaveSettings}
          />
          <LanguageRegionSection
            aiLanguage={settings.aiLanguage}
            timeZone={settings.timeZone}
            timeZoneOptions={timeZoneOptions(knownTimeZones(), settings.timeZone)}
            saveAction={demoSaveSettings}
          />
          <AppearanceSection tiltNotes={settings.tiltNotes} saveAction={demoSaveSettings} />
        </div>
      ),
    };
  }

  return {
    title: demoCopy.notFoundTitle,
    screen: <NotFound title={demoCopy.notFoundTitle} text={demoCopy.notFoundText} />,
  };
}

function NotFound({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-heading-h4">{title}</h1>
      <p className="text-body-m">{text}</p>
      <Link href={routes.board} className="self-start text-body-s font-bold">
        <span aria-hidden="true">← </span>
        {demoCopy.backToBoard}
      </Link>
    </div>
  );
}
