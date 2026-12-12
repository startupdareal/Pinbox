"use client";

// "De onde vem o tempo de volta" (PRD 0002 req. 25; PRD 0004 req. 24): Tempo de volta split
// into five sources, in a fixed order and color: Ignorados is triage, the four categories
// are the reading their post-its avoided. Each slice has a direct label with a leader line; no
// legend. Hovering a slice fades the others. The SVG is one image named by every slice.

import { useState } from "react";
import { pieSlices, placePieLabels, PIE_LAYOUT, slicePath } from "@/lib/charts";
import { formatNumber } from "@/lib/format";
import { TIME_SAVED_SOURCES, type TimeSavedSource } from "@/lib/time-saved";

export const sourceLabel: Record<TimeSavedSource, string> = {
  SKIPPED: "Ignorados",
  NEEDS_REPLY: "Precisa responder",
  NEEDS_ACTION: "Precisa de ação",
  DEADLINE: "Prazos",
  GOOD_TO_KNOW: "Para saber",
};

/** Fill classes from the color-checked palette (globals.css), never the note colors. */
const sourceFill: Record<TimeSavedSource, string> = {
  SKIPPED: "fill-chart-triage",
  NEEDS_REPLY: "fill-chart-reply",
  NEEDS_ACTION: "fill-chart-action",
  DEADLINE: "fill-chart-deadline",
  GOOD_TO_KNOW: "fill-chart-fyi",
};

export const sourcesPieCopy = {
  title: "De onde vem o tempo de volta",
  empty: "Ainda não há tempo de volta neste período.",
  value: (minutes: number, percent: number) => `${formatNumber(minutes)} min · ${percent}%`,
  aria: (parts: string[]) => `${sourcesPieCopy.title}: ${parts.join(", ")}.`,
} as const;

export function SourcesPie({ bySource }: { bySource: Record<TimeSavedSource, number> }) {
  const [hover, setHover] = useState<number | null>(null);
  const slices = pieSlices(TIME_SAVED_SOURCES.map((s) => bySource[s]));
  const labels = placePieLabels(slices);
  const { cx, cy, r } = PIE_LAYOUT;
  const describe = (index: number, fraction: number) => {
    const source = TIME_SAVED_SOURCES[index];
    return {
      name: sourceLabel[source],
      value: sourcesPieCopy.value(Math.round(bySource[source]), Math.round(fraction * 100)),
    };
  };

  return (
    <section aria-labelledby="stats-pie" className="flex flex-col gap-4">
      <h2 id="stats-pie" className="text-heading-h6 font-semibold">
        {sourcesPieCopy.title}
      </h2>
      <div className="flex items-center justify-center rounded-m bg-white p-6 shadow-card">
        {slices.length === 0 ? (
          <p className="text-body-s">{sourcesPieCopy.empty}</p>
        ) : (
          <svg
            viewBox="-230 -15 660 250"
            role="img"
            aria-label={sourcesPieCopy.aria(
              slices.map(
                (s) => `${describe(s.index, s.fraction).name} ${Math.round(s.fraction * 100)}%`,
              ),
            )}
            className="block h-auto w-full max-w-[760px]"
          >
            {labels.map((label) => {
              const slice = slices.find((s) => s.index === label.index)!;
              const text = describe(label.index, slice.fraction);
              const anchor = label.side === "right" ? "start" : "end";
              return (
                <g key={label.index} aria-hidden="true">
                  <polyline
                    points={label.line.map((p) => p.join(",")).join(" ")}
                    fill="none"
                    className="stroke-gray-800"
                    strokeWidth={1}
                  />
                  <text
                    x={label.x}
                    y={label.y - 2}
                    textAnchor={anchor}
                    fontSize={11}
                    className="fill-black"
                  >
                    <tspan x={label.x} fontWeight={500}>
                      {text.name}
                    </tspan>
                    <tspan x={label.x} dy={14} fontWeight={700}>
                      {text.value}
                    </tspan>
                  </text>
                </g>
              );
            })}
            {slices.map((slice) => {
              const text = describe(slice.index, slice.fraction);
              return (
                <path
                  key={slice.index}
                  d={slicePath(cx, cy, r, slice)}
                  data-slice={TIME_SAVED_SOURCES[slice.index]}
                  className={`${sourceFill[TIME_SAVED_SOURCES[slice.index]]} stroke-white transition-opacity duration-200`}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  opacity={hover !== null && hover !== slice.index ? 0.3 : 1}
                  onMouseEnter={() => setHover(slice.index)}
                  onMouseLeave={() => setHover(null)}
                >
                  <title>{`${text.name}: ${text.value}`}</title>
                </path>
              );
            })}
          </svg>
        )}
      </div>
    </section>
  );
}
