import Link from "next/link";
import { adminCopy } from "@/lib/admin-copy";
import {
  formatChange,
  formatCount,
  formatDays,
  formatDecimal,
  formatMinutes,
  formatPercent,
  formatShortMinutes,
  formatSeconds,
  formatTokens,
  formatUpdatedAt,
  NO_DATA,
} from "@/lib/admin-format";
import { routes } from "@/lib/routes";
import type { AdminMetrics } from "@/server/admin/metrics";
import { CapMeter } from "./CapMeter";
import { CohortTable } from "./CohortTable";
import { Funnel } from "./Funnel";
import { NorthStar } from "./NorthStar";
import { PeriodControl } from "./PeriodControl";
import { ProviderTable, ReasonBars } from "./QualityCharts";
import { SuggestionsBlock } from "./SuggestionsBlock";
import { Block, Tile } from "./Tile";

const orDash = (n: number | null) => (n === null ? NO_DATA : formatCount(n));

/**
 * Indicadores (PRD 0006 §4.4): aggregates only. Nothing here names a person, and nothing
 * links from a number to people (req. 9, 11).
 */
export function KpisScreen({
  metrics: m,
  cap,
  oauthTesting,
}: {
  metrics: AdminMetrics;
  /** GOOGLE_USER_CAP; 0 hides the meter. */
  cap: number;
  /** GOOGLE_OAUTH_STATUS is "testing": authorizations expire every 7 days (D131). */
  oauthTesting: boolean;
}) {
  const days = m.period;
  const { acquisition: acq, retention: ret, quality: q, value: v, operations: ops } = m;
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-heading-h4">{adminCopy.kpis}</h1>
          <p className="text-body-m">{adminCopy.kpisSubtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-body-s">{formatUpdatedAt(m.computedAt)}</span>
          <PeriodControl period={m.period} />
        </div>
      </header>

      <section aria-labelledby="ns-h" className="flex flex-wrap gap-4">
        <NorthStar data={m.northStar} />
        <div className="grid flex-[1_1_420px] grid-cols-2 gap-4">
          <Tile
            label={adminCopy.activesLabel}
            value={formatCount(m.actives.thisWeek)}
            line={adminCopy.activesLine(
              formatCount(m.actives.connected),
              formatChange(m.actives.change),
            )}
          />
          <Tile
            label={adminCopy.signupsLabel}
            value={formatCount(acq.signups)}
            line={adminCopy.signupsLine(days)}
          />
          <Tile
            label={adminCopy.activationLabel}
            value={formatPercent(acq.activation.rate, 0)}
            line={adminCopy.activationLine(acq.activation.activated, acq.activation.eligible)}
          />
          <Tile
            label={adminCopy.week4Label}
            value={formatPercent(ret.week4, 0)}
            line={adminCopy.week4Line}
          />
        </div>
      </section>

      <Block id="acq-h" title={adminCopy.acquisition} text={adminCopy.acquisitionText}>
        <div className="flex flex-wrap items-stretch gap-4">
          <Funnel data={acq} />
          <div className="flex flex-[1_1_260px] flex-col gap-4 [&>*]:flex-auto">
            <Tile
              label={adminCopy.timeToBoardLabel}
              value={formatMinutes(acq.minutesToFirstBoard)}
              line={adminCopy.timeToBoardLine}
            />
            <Tile
              label={adminCopy.refusalsLabel}
              value={formatCount(acq.refusals)}
              line={adminCopy.refusalsLine}
            />
          </div>
        </div>
      </Block>

      <Block id="ret-h" title={adminCopy.retention} text={adminCopy.retentionText}>
        <div className="flex flex-wrap items-stretch gap-4">
          <CohortTable rows={ret.cohorts} />
          <div className="flex flex-[1_1_260px] flex-col gap-4 [&>*]:flex-auto">
            <Tile
              label={adminCopy.disconnectedLabel}
              value={formatCount(ret.disconnected)}
              line={adminCopy.thisWeek}
            />
            <Tile
              label={adminCopy.deletedLabel}
              value={formatCount(ret.deleted)}
              line={adminCopy.thisWeek}
            />
            <Tile
              label={adminCopy.reconnectLabel}
              value={formatCount(ret.needsReconnect)}
              line={
                oauthTesting ? (
                  <>
                    {adminCopy.reconnectLine}. {adminCopy.testingNote}
                  </>
                ) : (
                  adminCopy.reconnectLine
                )
              }
            />
          </div>
        </div>
      </Block>

      <Block id="q-h" title={adminCopy.quality} text={adminCopy.qualityText}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <Tile
            label={adminCopy.hitLabel}
            value={formatPercent(q.hitRate)}
            line={adminCopy.hitLine(formatCount(q.rejected), days)}
          />
          <Tile
            label={adminCopy.rescuedLabel}
            value={q.rescuedPerThousand === null ? NO_DATA : formatDecimal(q.rescuedPerThousand)}
            line={adminCopy.rescuedLine}
          />
          <Tile
            label={adminCopy.failedLabel}
            value={formatPercent(q.failedRate)}
            line={adminCopy.failedLine}
          />
        </div>
        <div className="flex flex-wrap gap-4">
          <ReasonBars reasons={q.reasons} />
          <ProviderTable rows={q.providers} />
        </div>
      </Block>

      <SuggestionsBlock suggestions={m.suggestions} />

      <Block id="v-h" title={adminCopy.value} text={adminCopy.valueText}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <Tile
            label={adminCopy.savedLabel}
            value={formatMinutes(v.minutesPerUserWeek)}
            line={adminCopy.savedLine}
          />
          <Tile
            label={adminCopy.answeredLabel}
            value={formatPercent(v.answeredRate, 0)}
            line={adminCopy.answeredLine}
          />
          <Tile
            label={adminCopy.replyLabel}
            value={formatDays(v.meanAnswerDays)}
            line={adminCopy.replyLine}
          />
        </div>
      </Block>

      <Block id="ops-h" title={adminCopy.operations} text={adminCopy.operationsText}>
        <CapMeter grants={ops.grants} cap={cap} />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <Tile
            label={adminCopy.syncLabel}
            value={formatShortMinutes(ops.syncDelay?.medianMinutes ?? null)}
            line={
              ops.syncDelay
                ? adminCopy.syncLine(formatShortMinutes(ops.syncDelay.p95Minutes))
                : adminCopy.syncEmpty
            }
          />
          <Tile
            label={adminCopy.queueLabel}
            value={orDash(ops.queued)}
            line={adminCopy.queueLine}
          />
          <Tile
            label={adminCopy.failedJobsLabel}
            value={orDash(ops.failedJobs)}
            line={adminCopy.failedJobsLine}
          />
          <Tile
            label={adminCopy.gmailLabel}
            value={formatPercent(ops.gmailErrorRate)}
            line={adminCopy.gmailLine(formatPercent(ops.gmailQuotaUsed, 0))}
          />
          <Tile
            label={adminCopy.tokensLabel}
            value={formatTokens(ops.tokensPerActiveUser)}
            line={adminCopy.tokensLine}
          />
          <Tile
            label={adminCopy.analysisLabel}
            value={formatSeconds(ops.analysisMedianMs)}
            line={adminCopy.analysisLine}
          />
        </div>
      </Block>

      <p className="text-body-xss">
        {adminCopy.footer} <Link href={routes.adminUsers}>{adminCopy.users}</Link>.
      </p>
    </>
  );
}
