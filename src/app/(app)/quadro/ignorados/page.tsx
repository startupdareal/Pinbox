import type { Metadata } from "next";
import { Suspense } from "react";
import { SkippedList, skippedCopy } from "@/components/board/SkippedList";
import { getSkippedData } from "@/server/queries/skipped";
import { moveNoteToBoard } from "../actions";

export const metadata: Metadata = { title: skippedCopy.title };

/** Loads the skipped list (request-time data, behind Suspense). */
async function Skipped() {
  const data = await getSkippedData();
  return <SkippedList {...data} moveToBoard={moveNoteToBoard} />;
}

export default function SkippedPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-8" aria-busy="true">
          <h1 className="text-heading-h4">{skippedCopy.title}</h1>
          <p className="text-body-s">Carregando…</p>
        </div>
      }
    >
      <Skipped />
    </Suspense>
  );
}
