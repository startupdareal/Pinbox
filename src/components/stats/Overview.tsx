"use client";

// Stats › "Visão geral" (PRD 0002 req. 23–27; PRD 0004 §4.2–4.6): Time (four tiles),
// Coverage ("O que não passou batido"), Trust ("Acerto da triagem"), the bar chart, the pie,
// "Como a gente calcula" and "Por baixo do capô". Every number comes from the ledger.
// v5 (PRD 0005 req. 35–36): Coverage's fifth tile, "Aguardando resposta", and the row
// "Conversas que você fechou"; both hidden when the switch is off.

import Link from "next/link";
import type { BoardCategory } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import { formatPercent, formatSeconds, REJECTION_CATEGORIES, type StatsPeriod } from "@/lib/stats";
import { formatCompactCount, formatSavedTotal, READING_CPM } from "@/lib/time-saved";
import type { StatsData } from "@/server/queries/stats";
import { SavedChart } from "./SavedChart";
import { sourceLabel, SourcesPie } from "./SourcesPie";
import { StatTile } from "./StatTile";
import { SuggestionsSection } from "./SuggestionsSection";

const cpm = formatNumber(READING_CPM);

/** The square before each Coverage label: the pie's colors (req. 17). */
const categorySwatch: Record<BoardCategory, string> = {
  NEEDS_REPLY: "bg-chart-reply",
  NEEDS_ACTION: "bg-chart-action",
  DEADLINE: "bg-chart-deadline",
  GOOD_TO_KNOW: "bg-chart-fyi",
};

export const overviewCopy = {
  empty: "Ainda não há e-mails lidos neste período.",
  time: "Tempo de volta no período",
  total: "Tempo de volta",
  perDay: (minutes: number, weeks: number | null) =>
    `≈ ${formatNumber(minutes)} min por dia${weeks === null ? "" : ` em ${weeks === 1 ? "1 semana" : `${weeks} semanas`}`}`,
  avoided: "Leitura evitada",
  pages: (n: number) => `≈ ${formatNumber(n)} ${n === 1 ? "página" : "páginas"} que você não leu`,
  ignored: "Ruído filtrado",
  ignoredNote: (emails: number) =>
    `e-mails que você não precisou abrir, de ${formatNumber(emails)} lidos · `,
  triage: (time: string) => `${time} de triagem`,
  compare: "Com e sem Pinbox",
  compareNote: (without: string, withPinbox: string) =>
    `menos tempo nos e-mails: ${without} sem Pinbox · ${withPinbox} com`,
  compareFew: "Poucos e-mails para comparar",
  noTimeData: (n: number) =>
    `${formatNumber(n)} ${n === 1 ? "post-it sem dados de tempo ficou" : "post-its sem dados de tempo ficaram"} de fora.`,
  coverage: "O que não passou batido",
  coverageSub: "O que o Pinbox achou no meio dos seus e-mails neste período.",
  coverageLine: {
    NEEDS_REPLY: "pessoas esperando sua resposta",
    NEEDS_ACTION: "tarefas e pedidos para você fazer",
    DEADLINE: "datas que você poderia perder",
    GOOD_TO_KNOW: "novidades que valem a pena",
  } satisfies Record<BoardCategory, string>,
  resolved: (n: number) => ` · ${formatNumber(n)} ${n === 1 ? "resolvido" : "resolvidos"}`,
  awaiting: "Aguardando resposta",
  awaitingLine: (answered: number) =>
    `de quem você esperava retorno · ${formatNumber(answered)} já ${answered === 1 ? "respondeu" : "responderam"}`,
  closed: "Conversas que você fechou",
  closedSub: "E-mails que você enviou e que esperavam retorno, neste período.",
  answers: "Respostas recebidas",
  answersNote: "conversas que tiveram retorno",
  nudges: "Cobranças que funcionaram",
  nudgesNote: (worked: number, made: number) =>
    `${formatNumber(worked)} de ${formatNumber(made)} tiveram resposta em até 7 dias`,
  nudgesFewNote: "tiveram resposta em até 7 dias",
  answerTime: "Tempo de resposta",
  answerTimeNote: "em média, para responderem você",
  days: (days: number) =>
    `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(days)} ${days === 1 ? "dia" : "dias"}`,
  outOf: (part: number, whole: number) => `${formatNumber(part)} de ${formatNumber(whole)}`,
  datesBefore: (n: number) =>
    `${formatNumber(n)} ${n === 1 ? "data entrou" : "datas entraram"} na `,
  agenda: "agenda",
  datesAfter: (resolved: number, total: number) =>
    ` · ${formatNumber(resolved)} de ${formatNumber(total)} post-its resolvidos`,
  trust: "Acerto da triagem",
  trustSub: "Quantas vezes você precisou corrigir o Pinbox, segundo o que você marcou.",
  toRejections: "Ver onde a IA erra",
  fewData: "Poucos dados ainda:",
  fewDataNote: (n: number) =>
    ` ${formatNumber(n)} ${n === 1 ? "post-it" : "post-its"} no período. Os números podem variar bastante até juntar mais respostas.`,
  hit: "Post-its certeiros",
  hitNote: (rejected: number, created: number) =>
    `${formatNumber(rejected)} de ${formatNumber(created)} rejeitados`,
  rescued: "Ignorados resgatados",
  rescuedNote: (n: number) => `de ${formatNumber(n)} ignorados você marcou como importante`,
  how: "Como a gente calcula",
  formula: `tempo_lido(texto) = caracteres(texto) ÷ ${cpm} car/min

tempo de volta  = leitura evitada + triagem

leitura evitada = Σ post-its [ tempo_lido(novas)
                               − tempo_lido(card) ]
triagem         = e-mails ignorados × 6 s`,
  howItems: [
    [
      `${cpm} caracteres por minuto:`,
      "velocidade de leitura em português medida com os IReST (International Reading Speed Texts), textos padronizados para medir leitura em 17 idiomas.",
    ],
    [
      "Novas:",
      "as mensagens do fio que ainda não tinham entrado em um post-it, contando caracteres com espaços, depois de tirar citações de respostas, assinaturas e HTML.",
    ],
    [
      "Card:",
      'o que você lê no post-it: título, resumo e a linha "A fazer". Esse tempo é descontado. Se o card for maior que as mensagens novas, o post-it soma zero.',
    ],
    [
      "Quando conta:",
      "cada e-mail conta no dia em que chegou. Post-its abertos e resolvidos contam; os que você rejeita saem do total. Ao clicar no ✓, o aviso mostra quanto aquele post-it economizou, mas esse tempo já estava no total.",
    ],
    [
      "Ignorados:",
      "6 segundos para olhar o assunto e decidir que não importa. Não contamos o texto inteiro, porque ninguém leria todas as newsletters. Tipos que você desligou em Configurações contam aqui.",
    ],
    [
      "Quadros sugeridos:",
      'taxa de aceitação = aceitas ÷ (aceitas + "Agora não"). Sugestões que você viu e não respondeu ficam fora da taxa. Desfazer logo depois de criar conta como "Agora não".',
    ],
    [
      "Com e sem Pinbox:",
      "sem, você leria as conversas e faria a triagem; com, você lê só os cards.",
    ],
  ],
  hood: "Por baixo do capô",
  model: "Modelo",
  noModel: "Nenhum conectado",
  tokensIn: "Tokens enviados",
  tokensOut: "Tokens recebidos",
  latency: "Tempo médio por conversa",
  none: "—",
} as const;

export function Overview({
  data,
  period,
  onShowRejections,
}: {
  data: StatsData;
  period: StatsPeriod;
  /** "Ver onde a IA erra": the Rejeitados tab (req. 19). */
  onShowRejections: () => void;
}) {
  const { overview } = data;
  const { ledger, coverage, trust, range } = overview;
  const empty = ledger.emails === 0;
  const weeks = period === "tudo" ? ledger.buckets.length : null;

  return (
    <>
      {empty && <p className="text-body-m">{overviewCopy.empty}</p>}

      {/* D84: the tiles' own labels say what they are; the heading is for screen readers. */}
      <section aria-labelledby="stats-time" className="flex flex-col gap-4">
        <h2 id="stats-time" className="sr-only">
          {overviewCopy.time}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <StatTile
            dark
            label={overviewCopy.total}
            value={formatSavedTotal(ledger.total)}
            note={overviewCopy.perDay(Math.round(ledger.total / range.days), weeks)}
          />
          <StatTile
            label={overviewCopy.avoided}
            value={formatSavedTotal(ledger.avoided)}
            note={overviewCopy.pages(ledger.pages)}
          />
          <StatTile
            label={overviewCopy.ignored}
            value={formatNumber(ledger.ignored)}
            note={
              <>
                {overviewCopy.ignoredNote(ledger.emails)}
                <strong>{overviewCopy.triage(formatSavedTotal(ledger.triage))}</strong>
              </>
            }
          />
          <StatTile
            label={overviewCopy.compare}
            value={
              ledger.reduction === null
                ? overviewCopy.none
                : `${formatNumber(Math.round(ledger.reduction * 100))}%`
            }
            note={
              ledger.reduction === null
                ? overviewCopy.compareFew
                : overviewCopy.compareNote(
                    formatSavedTotal(ledger.without),
                    formatSavedTotal(ledger.with),
                  )
            }
          />
        </div>
        {ledger.noTimeData > 0 && (
          <p className="text-body-s">{overviewCopy.noTimeData(ledger.noTimeData)}</p>
        )}
      </section>

      <section aria-labelledby="stats-coverage" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="stats-coverage" className="text-heading-h6 font-semibold">
            {overviewCopy.coverage}
          </h2>
          <p className="text-body-s">{overviewCopy.coverageSub}</p>
        </div>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          {REJECTION_CATEGORIES.filter((c) => coverage.shown.includes(c)).map((category) => (
            <li key={category} className="flex flex-col gap-1 rounded-m bg-gray-300 p-6">
              <span className="flex items-center gap-2 text-body-s font-medium">
                <span
                  aria-hidden="true"
                  className={cx("size-4 flex-none rounded-[4px]", categorySwatch[category])}
                />
                {sourceLabel[category]}
              </span>
              <span className="font-display text-heading-h3">
                {formatNumber(coverage.byCategory[category].postIts)}
              </span>
              <span className="text-body-s">
                {overviewCopy.coverageLine[category]}
                {overviewCopy.resolved(coverage.byCategory[category].resolved)}
              </span>
            </li>
          ))}
          {coverage.awaiting && (
            <li className="flex flex-col gap-1 rounded-m bg-gray-300 p-6">
              <span className="flex items-center gap-2 text-body-s font-medium">
                <span aria-hidden="true" className="size-4 flex-none rounded-[4px] bg-black" />
                {overviewCopy.awaiting}
              </span>
              <span className="font-display text-heading-h3">
                {formatNumber(coverage.awaiting.started)}
              </span>
              <span className="text-body-s">
                {overviewCopy.awaitingLine(coverage.awaiting.answered)}
              </span>
            </li>
          )}
        </ul>
        <p className="text-body-s">
          {overviewCopy.datesBefore(coverage.dates)}
          <Link href={routes.agenda} className="underline">
            {overviewCopy.agenda}
          </Link>
          {overviewCopy.datesAfter(coverage.resolved, coverage.postIts)}
        </p>
      </section>

      {overview.closed && <ClosedConversations closed={overview.closed} />}

      <section aria-labelledby="stats-trust" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col gap-1">
            <h2 id="stats-trust" className="text-heading-h6 font-semibold">
              {overviewCopy.trust}
            </h2>
            <p className="text-body-s">{overviewCopy.trustSub}</p>
          </div>
          <button
            type="button"
            onClick={onShowRejections}
            className="min-h-11 text-body-s font-bold underline decoration-secondary decoration-2 underline-offset-[3px]"
          >
            {overviewCopy.toRejections}
          </button>
        </div>
        {trust.fewData && (
          <p className="rounded-m bg-tertiary px-4 py-2 text-body-s">
            <strong>{overviewCopy.fewData}</strong>
            {overviewCopy.fewDataNote(trust.created)}
          </p>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
          <StatTile
            label={overviewCopy.hit}
            value={trust.hitRate === null ? overviewCopy.none : formatPercent(trust.hitRate, 1)}
            note={overviewCopy.hitNote(trust.rejected, trust.created)}
          />
          <StatTile
            label={overviewCopy.rescued}
            value={formatNumber(trust.rescued)}
            note={overviewCopy.rescuedNote(trust.ignoredSeen)}
          />
        </div>
      </section>

      <SuggestionsSection suggestions={overview.suggestions} />

      {!empty && (
        <>
          <SavedChart buckets={ledger.buckets} bucket={range.bucket} period={period} />
          <SourcesPie bySource={ledger.bySource} />
        </>
      )}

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
            <HoodRow label={overviewCopy.latency} last>
              {overview.meanLatencyMs === null
                ? overviewCopy.none
                : formatSeconds(overview.meanLatencyMs)}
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

/** "Conversas que você fechou" (PRD 0005 req. 36). */
function ClosedConversations({ closed }: { closed: NonNullable<StatsData["overview"]["closed"]> }) {
  return (
    <section aria-labelledby="stats-closed" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="stats-closed" className="text-heading-h6 font-semibold">
          {overviewCopy.closed}
        </h2>
        <p className="text-body-s">{overviewCopy.closedSub}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
        <StatTile
          label={overviewCopy.answers}
          value={overviewCopy.outOf(closed.answered, closed.started)}
          note={overviewCopy.answersNote}
        />
        <StatTile
          label={overviewCopy.nudges}
          value={
            closed.fewNudges
              ? overviewCopy.outOf(closed.nudgesWorked, closed.nudgesMade)
              : `${Math.round((closed.nudgesWorked / closed.nudgesMade) * 100)}%`
          }
          note={
            closed.fewNudges
              ? overviewCopy.nudgesFewNote
              : overviewCopy.nudgesNote(closed.nudgesWorked, closed.nudgesMade)
          }
        />
        <StatTile
          label={overviewCopy.answerTime}
          value={
            closed.meanAnswerDays === null
              ? overviewCopy.none
              : overviewCopy.days(closed.meanAnswerDays)
          }
          note={overviewCopy.answerTimeNote}
        />
      </div>
    </section>
  );
}
