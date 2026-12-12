import type { Metadata } from "next";
import { pageTitle } from "@/lib/copy";
import { Suspense } from "react";
import { BoardScreen } from "@/components/board/BoardScreen";
import { DailySummaryCard } from "@/components/board/DailySummaryCard";
import { SkippedStrip } from "@/components/board/SkippedStrip";
import { filterFromParam } from "@/lib/board";
import { parseReadWindowParam } from "@/lib/read-window";
import { getBoardData } from "@/server/queries/board";
import { getBoardWeek } from "@/server/queries/stats";
import { markNoteDone, rejectBoardNote, reopenBoardNote, undoNoteFeedback } from "./actions";

export const metadata: Metadata = { title: pageTitle.board };

/** Loads the board (request-time data, behind Suspense). */
async function Board({ searchParams }: { searchParams: PageProps<"/quadro">["searchParams"] }) {
  const params = await searchParams;
  // The 7-day line reads Stats' cached "7 dias", whatever `?dias=` says (PRD 0004 req. 29).
  const [data, week] = await Promise.all([
    getBoardData(parseReadWindowParam(params.dias)),
    getBoardWeek(),
  ]);
  const { summary, summaryTime, skippedByReason, ...board } = data;
  const skippedCount = Object.values(skippedByReason).reduce((sum, n) => sum + n, 0);
  return (
    <BoardScreen
      {...board}
      initialFilter={filterFromParam(params.filtro)}
      hasSummary={summary !== null}
      feedback={{
        done: markNoteDone,
        reject: rejectBoardNote,
        reopen: reopenBoardNote,
        undo: undoNoteFeedback,
      }}
      skipped={<SkippedStrip byReason={skippedByReason} />}
      summary={
        <DailySummaryCard
          summary={summary}
          onBoard={board.notes.filter((note) => !note.resolved).length}
          skipped={skippedCount}
          summaryTime={summaryTime}
          now={new Date(board.now)}
          timeZone={board.timeZone}
          week={week}
        />
      }
    />
  );
}

export default function BoardPage({ searchParams }: PageProps<"/quadro">) {
  return (
    <Suspense fallback={<BoardLoading />}>
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

function BoardLoading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <h1 className="text-heading-h4">{pageTitle.board}</h1>
      <p className="text-body-s">Carregando suas notas…</p>
    </div>
  );
}
