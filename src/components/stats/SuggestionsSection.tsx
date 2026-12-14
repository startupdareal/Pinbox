import Link from "next/link";
import type { SuggestionAnswer, StatsSuggestions } from "@/lib/board-suggestions";
import { cx } from "@/lib/cx";
import { formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import { dayMonth, formatPercent } from "@/lib/stats";
import { MagicWand } from "../icons";
import { StatTile } from "./StatTile";

// Stats › Visão geral › "Quadros sugeridos pela IA" (PRD 0008 req. 26–30, D189, D190, D214,
// D215): the suggestions shown in the period, and the last five whatever the period.

export const suggestionsStatsCopy = {
  title: "Quadros sugeridos pela IA",
  sub: 'Quantas sugestões de "Sugerir quadros" você aceitou e quantas dispensou com "Agora não".',
  rate: "Taxa de aceitação",
  rateNote: (accepted: number, answered: number) =>
    `${formatNumber(accepted)} de ${formatNumber(answered)} respondidas viraram quadro`,
  dismissed: "Dispensadas (Agora não)",
  dismissedNote: (share: string) => `${share} das respondidas`,
  unanswered: "Sem resposta",
  unansweredNote: (shown: number) => `de ${formatNumber(shown)} sugeridas no período, fora da taxa`,
  inUse: "Ainda em uso",
  inUseNote: (accepted: number) =>
    `dos ${formatNumber(accepted)} quadros aceitos, abertos nos últimos 7 dias`,
  recent: "Sugestões mais recentes",
  when: "Quando",
  name: "Quadro sugerido",
  why: "Por que a IA sugeriu",
  answer: "Sua resposta",
  answers: {
    ACCEPTED: "Aceita",
    DISMISSED: "Agora não",
    UNANSWERED: "Sem resposta",
  } satisfies Record<SuggestionAnswer, string>,
  empty: "Você ainda não pediu sugestões de quadros.",
  suggestNow: "Sugerir agora",
  none: "—",
} as const;

/** The answer chips (D215). */
const chip: Record<SuggestionAnswer, string> = {
  ACCEPTED: "bg-primary px-2.5 py-0.5 font-bold",
  DISMISSED: "border border-black bg-white px-[9px] py-px font-bold",
  UNANSWERED: "bg-gray-400 px-2.5 py-0.5 font-medium",
};

const headCell = "border-b border-gray-600 bg-gray-400 px-4 py-3 text-left font-bold";
const bodyCell = "border-b border-gray-600 px-4 py-3";

export function SuggestionsSection({ suggestions: s }: { suggestions: StatsSuggestions }) {
  const c = suggestionsStatsCopy;
  // req. 30: "never had a suggestion shown"; the table ignores the period, so it tells.
  const never = s.recent.length === 0;
  return (
    <section aria-labelledby="stats-suggestions" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2
          id="stats-suggestions"
          className="flex items-center gap-2 text-heading-h6 font-semibold"
        >
          <MagicWand size={24} aria-hidden="true" className="flex-none" />
          {c.title}
        </h2>
        <p className="text-body-s">{c.sub}</p>
      </div>
      {never ? (
        <p className="text-body-s">
          {c.empty}{" "}
          <Link
            href={routes.suggestBoards}
            className="font-bold underline decoration-secondary decoration-2 underline-offset-[3px]"
          >
            {c.suggestNow}
          </Link>
        </p>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <StatTile
              label={c.rate}
              value={s.answered ? formatPercent(s.accepted, s.answered) : c.none}
              note={c.rateNote(s.accepted, s.answered)}
            />
            <StatTile
              label={c.dismissed}
              value={formatNumber(s.dismissed)}
              note={c.dismissedNote(s.answered ? formatPercent(s.dismissed, s.answered) : c.none)}
            />
            <StatTile
              label={c.unanswered}
              value={formatNumber(s.unanswered)}
              note={c.unansweredNote(s.shown)}
            />
            <StatTile
              label={c.inUse}
              value={formatNumber(s.inUse)}
              note={c.inUseNote(s.accepted)}
            />
          </div>
          {/* Focusable, so a keyboard can scroll the table when it's wider than the page. */}
          <div
            role="region"
            aria-labelledby="stats-suggestions-recent"
            tabIndex={0}
            className="overflow-x-auto rounded-m shadow-card"
          >
            <table className="w-full min-w-[760px] bg-white text-left text-body-s">
              <caption
                id="stats-suggestions-recent"
                className="pb-2 text-left font-bold [caption-side:top]"
              >
                {c.recent}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={`${headCell} w-[14%] pl-6`}>
                    {c.when}
                  </th>
                  <th scope="col" className={`${headCell} w-[30%]`}>
                    {c.name}
                  </th>
                  <th scope="col" className={`${headCell} w-[36%]`}>
                    {c.why}
                  </th>
                  <th scope="col" className={`${headCell} w-[20%] pr-6`}>
                    {c.answer}
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.recent.map((row) => (
                  <tr key={row.id} className="last:[&>*]:border-b-0">
                    <td className={`${bodyCell} pl-6 whitespace-nowrap`}>{dayMonth(row.day)}</td>
                    <th scope="row" className={`${bodyCell} font-semibold`}>
                      {row.name}
                    </th>
                    <td className={bodyCell}>{row.reason}</td>
                    <td className={`${bodyCell} pr-6`}>
                      <span
                        className={cx(
                          "inline-block rounded-full text-body-xss whitespace-nowrap text-black",
                          chip[row.answer],
                        )}
                      >
                        {c.answers[row.answer]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
