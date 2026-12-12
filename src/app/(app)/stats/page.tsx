import type { Metadata } from "next";
import { Suspense } from "react";
import { StatsScreen } from "@/components/stats/StatsScreen";
import { pageTitle } from "@/lib/copy";
import { parseStatsPeriod, parseStatsTab } from "@/lib/stats";
import { getStatsData } from "@/server/queries/stats";

export const metadata: Metadata = { title: pageTitle.stats };

/** Loads the numbers for the period in the URL (request-time data, behind Suspense). */
async function Stats({ searchParams }: { searchParams: PageProps<"/stats">["searchParams"] }) {
  const params = await searchParams;
  const period = parseStatsPeriod(params.periodo);
  const data = await getStatsData(period);
  return (
    <StatsScreen key={period} period={period} initialTab={parseStatsTab(params.aba)} data={data} />
  );
}

export default function StatsPage({ searchParams }: PageProps<"/stats">) {
  return (
    <Suspense fallback={<StatsLoading />}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

function StatsLoading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <h1 className="text-heading-h4">{pageTitle.stats}</h1>
      <p className="text-body-s">Carregando seus números…</p>
    </div>
  );
}
