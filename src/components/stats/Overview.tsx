"use client";

// Stats › "Visão geral" (PRD 0002 req. 23–27; tasks 6.3–6.6): the four tiles, the bar chart,
// the pie, "Como a gente calcula" and "Por baixo do capô".

import { formatNumber } from "@/lib/format";
import { countWithShare, formatPercent, formatSeconds, type StatsPeriod } from "@/lib/stats";
import {
  formatCompactCount,
  formatSavedTotal,
  READING_CPM,
  TRIAGE_SECONDS,
} from "@/lib/time-saved";
import type { StatsData } from "@/server/queries/stats";
import { SavedChart } from "./SavedChart";
import { SourcesPie } from "./SourcesPie";
import { StatTile } from "./StatTile";

const cpm = formatNumber(READING_CPM);

export const overviewCopy = {
  tiles: "Resumo do período",
  saved: "Tempo economizado",
  perDay: (minutes: number, weeks: number | null) =>
    `≈ ${formatNumber(minutes)} min por dia${weeks === null ? "" : ` em ${weeks === 1 ? "1 semana" : `${weeks} semanas`}`}`,
  emails: "E-mails lidos pelo Pinbox",
  skipped: (n: number) => `${formatNumber(n)} foram para Ignorados`,
  postIts: "Viraram post-it",
  postItsShare: (share: string) => `${share} dos e-mails`,
  chars: "Caracteres que você não leu",
  charsNote: "trocados por cards curtos",
  how: "Como a gente calcula",
  formula: `tempo_lido(texto) = caracteres(texto) ÷ ${cpm} car/min\n\neconomia = Σ post-its [ tempo_lido(conversa) − tempo_lido(card) ]\n         + e-mails_ignorados × ${TRIAGE_SECONDS} s`,
  howItems: [
    [
      `${cpm} caracteres por minuto:`,
      "velocidade de leitura em português medida com os IReST (International Reading Speed Texts), textos padronizados para medir leitura em 17 idiomas.",
    ],
    [
      "Conversa:",
      "todos os e-mails do fio, contando caracteres com espaços, depois de tirar citações de respostas, assinaturas e HTML.",
    ],
    [
      "Card:",
      'o que você lê no post-it: título, resumo e a linha "A fazer". Esse tempo é descontado.',
    ],
    [
      "Quando conta:",
      "todo post-it gerado conta no dia em que a IA o criou, esteja aberto, resolvido ou rejeitado. Ao clicar no ✓, o aviso mostra quanto aquele post-it economizou, mas esse tempo já estava no total: nada é somado de novo.",
    ],
    [
      "Ignorados:",
      `${TRIAGE_SECONDS} segundos para olhar o assunto e decidir que não importa. Não contamos o texto inteiro, porque ninguém leria todas as newsletters.`,
    ],
  ],
  hood: "Por baixo do capô",
  model: "Modelo",
  noModel: "Nenhum conectado",
  tokensIn: "Tokens enviados",
  tokensOut: "Tokens recebidos",
  latency: "Tempo médio por conversa",
  rejected: "Rejeitados (polegar para baixo)",
  shouldBeOnBoard: 'Marcados "Deveria estar no quadro"',
  none: "—",
} as const;

export function Overview({ data, period }: { data: StatsData; period: StatsPeriod }) {
  const { overview } = data;
  const { timeSaved, range } = overview;
  const emails = timeSaved.postIts + timeSaved.skipped;
  const weeks = period === "tudo" ? timeSaved.buckets.length : null;

  return (
    <>
      <section
        aria-label={overviewCopy.tiles}
        className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
      >
        <StatTile
          dark
          label={overviewCopy.saved}
          value={formatSavedTotal(timeSaved.totalMinutes)}
          note={overviewCopy.perDay(Math.round(timeSaved.totalMinutes / range.days), weeks)}
        />
        <StatTile
          label={overviewCopy.emails}
          value={formatNumber(emails)}
          note={overviewCopy.skipped(timeSaved.skipped)}
        />
        <StatTile
          label={overviewCopy.postIts}
          value={formatNumber(timeSaved.postIts)}
          note={overviewCopy.postItsShare(formatPercent(timeSaved.postIts, emails))}
        />
        <StatTile
          label={overviewCopy.chars}
          value={formatCompactCount(timeSaved.charsNotRead)}
          note={overviewCopy.charsNote}
        />
      </section>

      <SavedChart buckets={timeSaved.buckets} bucket={range.bucket} period={period} />

      <SourcesPie bySource={timeSaved.bySource} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-6">
        <section
          aria-labelledby="stats-how"
          className="flex flex-col gap-4 rounded-m bg-tertiary p-6"
        >
          <h2 id="stats-how" className="text-content-m">
            {overviewCopy.how}
          </h2>
          <pre className="rounded-m bg-black p-4 font-mono text-[13px] leading-[1.6] whitespace-pre-wrap text-white">
            {overviewCopy.formula}
          </pre>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-body-s">
            {overviewCopy.howItems.map(([term, text]) => (
              <li key={term}>
                <strong>{term}</strong> {text}
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="stats-hood"
          className="flex flex-col gap-4 rounded-m bg-gray-300 p-6"
        >
          <h2 id="stats-hood" className="text-content-m">
            {overviewCopy.hood}
          </h2>
          <dl className="flex flex-col">
            <HoodRow label={overviewCopy.model} mono>
              {overview.model ?? overviewCopy.noModel}
            </HoodRow>
            <HoodRow label={overviewCopy.tokensIn}>{formatCompactCount(overview.tokensIn)}</HoodRow>
            <HoodRow label={overviewCopy.tokensOut}>
              {formatCompactCount(overview.tokensOut)}
            </HoodRow>
            <HoodRow label={overviewCopy.latency}>
              {overview.meanLatencyMs === null
                ? overviewCopy.none
                : formatSeconds(overview.meanLatencyMs)}
            </HoodRow>
            <HoodRow label={overviewCopy.rejected}>
              {countWithShare(overview.rejected, timeSaved.postIts)}
            </HoodRow>
            <HoodRow label={overviewCopy.shouldBeOnBoard} last>
              {countWithShare(overview.shouldBeOnBoard, timeSaved.postIts)}
            </HoodRow>
          </dl>
        </section>
      </div>
    </>
  );
}

function HoodRow({
  label,
  children,
  mono = false,
  last = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
  last?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-4 py-2 text-body-s ${last ? "" : "border-b border-gray-600"}`}
    >
      <dt>{label}</dt>
      <dd className={`text-right font-bold tabular-nums ${mono ? "font-mono break-all" : ""}`}>
        {children}
      </dd>
    </div>
  );
}
