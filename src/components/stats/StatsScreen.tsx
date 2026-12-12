"use client";

// Stats for nerds (PRD 0002 §4.5, §4.7; tasks 6.1, 7.2): the header with the period control,
// the two tabs and their panels. The period is in the URL and reloads the numbers; the tab is
// in the URL too (D52) but both tabs' data are already here, so switching is instant.

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { pageTitle } from "@/lib/copy";
import { cx } from "@/lib/cx";
import {
  STATS_PERIODS,
  STATS_TABS,
  statsPeriodLabel,
  statsTabLabel,
  statsUrl,
  type StatsPeriod,
  type StatsTab,
} from "@/lib/stats";
import type { StatsData } from "@/server/queries/stats";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Overview } from "./Overview";
import { Rejections } from "./Rejections";

export const statsCopy = {
  title: pageTitle.stats,
  subtitle: "O que o Pinbox fez por você no período, e como a gente calcula.",
  period: "Período",
  tabs: "Seções",
} as const;

export function StatsScreen({
  period,
  initialTab,
  data,
}: {
  period: StatsPeriod;
  initialTab: StatsTab;
  data: StatsData;
}) {
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const [pending, startTransition] = useTransition();
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const chooseTab = (next: StatsTab) => {
    setTab(next);
    // Next.js keeps useSearchParams in step with the native History API.
    window.history.replaceState(null, "", statsUrl(period, next));
  };

  const choosePeriod = (next: StatsPeriod) => {
    startTransition(() => router.push(statsUrl(next, tab), { scroll: false }));
  };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = STATS_TABS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs.current[next]?.focus();
    chooseTab(STATS_TABS[next]);
  };

  return (
    <div className="flex flex-col gap-8" aria-busy={pending || undefined}>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-heading-h4">{statsCopy.title}</h1>
          <p className="text-body-m">{statsCopy.subtitle}</p>
        </div>
        <SegmentedControl
          label={statsCopy.period}
          hideLabel
          options={STATS_PERIODS.map((value) => ({ value, label: statsPeriodLabel[value] }))}
          value={period}
          onChange={choosePeriod}
        />
      </header>

      <div
        role="tablist"
        aria-label={statsCopy.tabs}
        className="flex gap-6 border-b border-gray-600"
      >
        {STATS_TABS.map((value, index) => {
          const selected = value === tab;
          return (
            <button
              key={value}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              id={`${id}-tab-${value}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel-${value}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => chooseTab(value)}
              onKeyDown={(event) => onTabKey(event, index)}
              className={cx(
                "-mb-px min-h-12 border-b-3 px-1 text-body-m",
                selected ? "border-black font-bold" : "border-transparent font-medium",
              )}
            >
              {statsTabLabel[value]}
            </button>
          );
        })}
      </div>

      {STATS_TABS.map((value) => (
        <div
          key={value}
          id={`${id}-panel-${value}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${value}`}
          hidden={value !== tab}
          className="flex flex-col gap-8"
        >
          {value === tab &&
            (value === "visao-geral" ? (
              <Overview
                data={data}
                period={period}
                onShowRejections={() => {
                  chooseTab("rejeitados");
                  tabs.current[STATS_TABS.indexOf("rejeitados")]?.focus();
                }}
              />
            ) : (
              <Rejections data={data} />
            ))}
        </div>
      ))}
    </div>
  );
}
