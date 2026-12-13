// Stats › "Rejeitados" (PRD 0002 req. 36–39; tasks 7.2–7.3): the intro, the four tiles, the
// "Onde a IA erra" matrix with the rates, and the 20 most recent rejections. v5 adds the
// "Aguardando" row (its rejections ÷ cycles started) and "Eu não esperava resposta" under the
// first reason, the label that reason has on those post-its (PRD 0005 req. 39).

import Link from "next/link";
import { awaitingCopy } from "@/lib/awaiting-copy";
import { categoryLabel, isBoardCategory } from "@/lib/copy";
import { matrixShade } from "@/lib/charts";
import { formatNumber } from "@/lib/format";
import { REJECT_REASONS, rejectReasonLabel } from "@/lib/reject";
import { routes } from "@/lib/routes";
import { formatPercent, REJECTION_ROWS, rejectionWhen, type RejectionRow } from "@/lib/stats";
import type { StatsData } from "@/server/queries/stats";
import { StatTile } from "./StatTile";

/** Fewer rejections than this and the numbers get a warning (req. 38). */
export const LOW_DATA_REJECTIONS = 10;

const categoryName: Record<RejectionRow, string> = {
  NEEDS_REPLY: "Precisa responder",
  NEEDS_ACTION: "Precisa de ação",
  DEADLINE: "Prazos",
  GOOD_TO_KNOW: "Para saber",
  AWAITING_REPLY: "Aguardando",
};

const rejections = (n: number) => (n === 1 ? "1 rejeição" : `${formatNumber(n)} rejeições`);

export const rejectionsCopy = {
  intro:
    "Post-its que você marcou com o polegar para baixo e o motivo de cada um. Eles saem do quadro, e a IA usa esses sinais para errar menos.",
  tiles: "Motivos",
  total: "Rejeitados",
  totalShare: (share: string) => `${share} dos post-its do período`,
  reasonShare: (count: number, marks: number) =>
    `${marks > 0 ? Math.round((count / marks) * 100) : 0}% das rejeições`,
  matrix: "Onde a IA erra",
  matrixHelp:
    "Rejeições por categoria e motivo. Quanto mais escura a célula, mais rejeições. A última coluna mostra a taxa: rejeições ÷ post-its daquela categoria no período.",
  lowData: (n: number) =>
    `${rejections(n)} no período. Os números podem variar bastante até juntar mais respostas.`,
  lowDataLead: "Poucos dados ainda:",
  category: "Categoria",
  reasonColumn: {
    WRONG_CATEGORY: "Categorizado errado",
    BAD_SUMMARY: "Resumo não estava bom",
    OUT_OF_PERIOD: "Fora do período",
  },
  awaitingReason: `ou "${awaitingCopy.rejectReason}"`,
  rate: "Taxa de rejeição",
  rateOf: (rejected: number, postIts: number) =>
    `${formatNumber(rejected)} de ${formatNumber(postIts)}`,
  legacy: (n: number) =>
    n === 1 ? "1 rejeição antiga sem motivo" : `${formatNumber(n)} rejeições antigas sem motivo`,
  recent: "Mais recentes",
  recentHint: "Um post-it pode ter mais de um motivo",
  when: "Quando",
  postIt: "Post-it",
  reasons: "Onde erramos",
  noReason: "Sem motivo",
  gone: "Conversa removida",
  empty: "Nenhum post-it rejeitado neste período.",
} as const;

const headCell = "border-b border-gray-600 bg-gray-400 px-4 py-3 text-left font-bold";
const bodyCell = "border-b border-gray-600 px-4 py-3";

export function Rejections({ data }: { data: StatsData }) {
  const r = data.rejections;
  const now = new Date(data.now);
  const maxCell = Math.max(
    1,
    ...REJECTION_ROWS.flatMap((c) => REJECT_REASONS.map((reason) => r.matrix[c][reason])),
  );

  return (
    <>
      <p className="max-w-[760px] text-body-m">{rejectionsCopy.intro}</p>

      <section
        aria-label={rejectionsCopy.tiles}
        className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
      >
        <StatTile
          dark
          label={rejectionsCopy.total}
          value={formatNumber(r.total)}
          note={rejectionsCopy.totalShare(formatPercent(r.total, r.postIts))}
        />
        {REJECT_REASONS.map((reason) => (
          <StatTile
            key={reason}
            label={rejectReasonLabel[reason]}
            value={formatNumber(r.reasonCounts[reason])}
            note={rejectionsCopy.reasonShare(r.reasonCounts[reason], r.marks)}
          />
        ))}
      </section>

      <section
        aria-labelledby="stats-matrix"
        className="flex flex-col gap-4 rounded-m bg-white p-6 shadow-card"
      >
        <div className="flex flex-col gap-1">
          <h2 id="stats-matrix" className="text-heading-h6 font-semibold">
            {rejectionsCopy.matrix}
          </h2>
          <p className="text-body-s">{rejectionsCopy.matrixHelp}</p>
        </div>
        {r.total < LOW_DATA_REJECTIONS && (
          <p className="rounded-m bg-tertiary px-4 py-2 text-body-s">
            <strong>{rejectionsCopy.lowDataLead}</strong> {rejectionsCopy.lowData(r.total)}
          </p>
        )}
        <div className="overflow-x-auto">
          <table
            aria-labelledby="stats-matrix"
            className="w-full min-w-[760px] text-center text-body-s"
          >
            <thead>
              <tr>
                <th scope="col" className="w-[22%] border-b border-gray-600 py-2 pr-4 text-left">
                  {rejectionsCopy.category}
                </th>
                {REJECT_REASONS.map((reason) => (
                  <th key={reason} scope="col" className="w-[16%] border-b border-gray-600 p-2">
                    {rejectionsCopy.reasonColumn[reason]}
                    {reason === "WRONG_CATEGORY" && (
                      <span className="block text-body-xss font-normal">
                        {rejectionsCopy.awaitingReason}
                      </span>
                    )}
                  </th>
                ))}
                <th scope="col" className="w-[30%] border-b border-gray-600 py-2 pl-4 text-left">
                  {rejectionsCopy.rate}
                </th>
              </tr>
            </thead>
            <tbody>
              {REJECTION_ROWS.map((category) => {
                const { rejected, postIts } = r.byCategory[category];
                const rate = postIts > 0 ? Math.min(100, (rejected / postIts) * 100) : 0;
                return (
                  <tr key={category}>
                    <th scope="row" className="py-1 pr-4 text-left font-medium">
                      {categoryName[category]}
                    </th>
                    {REJECT_REASONS.map((reason) => {
                      const shade = matrixShade(r.matrix[category][reason], maxCell);
                      return (
                        <td key={reason} className="p-1">
                          <div
                            data-cell
                            style={
                              shade.alpha > 0 ? { backgroundColor: shade.background } : undefined
                            }
                            className={
                              "flex h-10 items-center justify-center rounded-s tabular-nums " +
                              (shade.alpha === 0
                                ? "bg-gray-300 font-normal"
                                : shade.whiteText
                                  ? "font-bold text-white"
                                  : "font-bold text-black")
                            }
                          >
                            {shade.text}
                          </div>
                        </td>
                      );
                    })}
                    <td className="py-1 pl-4 text-left">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex h-2 grow overflow-hidden rounded-full bg-gray-400"
                        >
                          <span
                            className="block h-full bg-black"
                            style={{ width: `${rate.toFixed(1)}%` }}
                          />
                        </span>
                        <span className="w-32 flex-none tabular-nums">
                          <strong>{formatPercent(rejected, postIts)}</strong> ·{" "}
                          {rejectionsCopy.rateOf(rejected, postIts)}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {r.legacy > 0 && <p className="text-body-xss">{rejectionsCopy.legacy(r.legacy)}</p>}
      </section>

      <section aria-labelledby="stats-recent" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 id="stats-recent" className="text-heading-h6 font-semibold">
            {rejectionsCopy.recent}
          </h2>
          <span className="text-body-s">{rejectionsCopy.recentHint}</span>
        </div>
        {r.recent.length === 0 ? (
          <p className="text-body-s">{rejectionsCopy.empty}</p>
        ) : (
          <div className="overflow-x-auto rounded-m shadow-card">
            <table
              aria-labelledby="stats-recent"
              className="w-full min-w-[760px] bg-white text-left text-body-s"
            >
              <thead>
                <tr>
                  <th scope="col" className={`${headCell} w-[14%] pl-6`}>
                    {rejectionsCopy.when}
                  </th>
                  <th scope="col" className={`${headCell} w-[36%]`}>
                    {rejectionsCopy.postIt}
                  </th>
                  <th scope="col" className={`${headCell} w-[18%]`}>
                    {rejectionsCopy.category}
                  </th>
                  <th scope="col" className={`${headCell} w-[32%] pr-6`}>
                    {rejectionsCopy.reasons}
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.recent.map((row) => (
                  <tr key={row.id} className="last:[&>*]:border-b-0">
                    <td className={`${bodyCell} pl-6 whitespace-nowrap`}>
                      {rejectionWhen(new Date(row.at), now, data.timeZone)}
                    </td>
                    <th scope="row" className={`${bodyCell} font-semibold`}>
                      {row.threadId ? (
                        <Link href={routes.conversation(row.threadId)}>
                          {row.title ?? rejectionsCopy.gone}
                        </Link>
                      ) : (
                        (row.title ?? rejectionsCopy.gone)
                      )}
                    </th>
                    <td className={bodyCell}>
                      {isBoardCategory(row.category)
                        ? categoryName[row.category]
                        : categoryLabel[row.category]}
                    </td>
                    <td className={`${bodyCell} pr-6`}>
                      {row.reasons.length === 0 ? (
                        rejectionsCopy.noReason
                      ) : (
                        <ul className="flex flex-wrap gap-1">
                          {row.reasons.map((reason) => (
                            <li
                              key={reason}
                              className="rounded-full border border-gray-700 px-2.5 py-0.5 text-body-xss font-medium whitespace-nowrap"
                            >
                              {rejectReasonLabel[reason]}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
