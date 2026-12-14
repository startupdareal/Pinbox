import { adminCopy } from "@/lib/admin-copy";
import { formatCount, formatPercent, NO_DATA } from "@/lib/admin-format";
import type { AdminSuggestions, PositionBar } from "@/server/admin/suggestions";
import { BarTip } from "./BarTip";
import { Block, Tile } from "./Tile";

// "Quadros sugeridos pela IA" on Indicadores (PRD 0008 req. 33–36, D216): four tiles over
// the period's cohort and one 100% bar per position. Counts only (D192).

/** "oculto", telling why on hover and focus (req. 36). */
function Hidden({ tip = adminCopy.hiddenTip }: { tip?: string }) {
  return (
    <BarTip tip={tip} className="inline-block w-auto">
      {adminCopy.hidden}
    </BarTip>
  );
}

export function SuggestionsBlock({ suggestions }: { suggestions: AdminSuggestions }) {
  const { tiles } = suggestions;
  const t = tiles.hidden ? null : tiles.value;
  return (
    <Block id="sug-h" title={adminCopy.suggestions} text={adminCopy.suggestionsText}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Tile
          label={adminCopy.sugRateLabel}
          value={t ? formatPercent(t.acceptanceRate) : <Hidden />}
          line={
            t
              ? adminCopy.sugRateLine(formatCount(t.accepted), formatCount(t.answered))
              : adminCopy.sugHiddenLine
          }
        />
        <Tile
          label={adminCopy.sugDismissedLabel}
          value={t ? formatCount(t.dismissed) : <Hidden />}
          line={
            t
              ? adminCopy.sugDismissedLine(
                  formatPercent(t.dismissedShare),
                  formatCount(t.unanswered),
                )
              : adminCopy.sugHiddenLine
          }
        />
        <Tile
          label={adminCopy.sugUsersLabel}
          value={
            t ? (
              adminCopy.sugUsersValue(formatCount(t.usersAccepted), formatCount(t.usersShown))
            ) : (
              <Hidden />
            )
          }
          line={t ? adminCopy.sugUsersLine : adminCopy.sugHiddenLine}
        />
        <Tile
          label={adminCopy.sugInUseLabel}
          value={t ? t.inUseShare === null ? NO_DATA : formatPercent(t.inUseShare, 0) : <Hidden />}
          line={
            !t
              ? adminCopy.sugHiddenLine
              : t.inUseShare === null
                ? adminCopy.sugInUseNone
                : adminCopy.sugInUseLine
          }
        />
      </div>
      <PositionBars positions={suggestions.positions} />
    </Block>
  );
}

/** "Respostas por posição na lista": accepted in black, Agora não in #D1D1D1 (req. 35). */
export function PositionBars({ positions }: { positions: PositionBar[] }) {
  return (
    <figure className="m-0 flex flex-col gap-4 rounded-m bg-white p-6 shadow-card">
      <figcaption className="flex flex-col gap-1">
        <span className="font-display text-content-m">{adminCopy.positions}</span>
        <span className="text-body-s">{adminCopy.positionsText}</span>
      </figcaption>
      <ul aria-hidden="true" className="flex flex-wrap gap-4 text-body-s">
        <li className="inline-flex items-center gap-2">
          <span className="size-3 rounded-[3px] bg-black" />
          {adminCopy.positionAccepted}
        </li>
        <li className="inline-flex items-center gap-2">
          <span className="size-3 rounded-[3px] bg-gray-700" />
          {adminCopy.positionDismissed}
        </li>
      </ul>
      {positions.map(({ position, bar }) => {
        const label = adminCopy.positionLabel(position);
        return (
          <div
            key={position}
            className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto] items-center gap-4"
          >
            <span className="text-body-s font-semibold">{label}</span>
            {bar.hidden ? (
              <BarTip
                tip={adminCopy.positionHiddenTip(label)}
                className="block h-6 rounded-[4px] bg-gray-400"
              />
            ) : (
              <BarTip
                tip={adminCopy.positionTip(
                  label,
                  formatCount(bar.value.accepted),
                  formatCount(bar.value.dismissed),
                )}
                className="flex h-6 gap-0.5"
              >
                {bar.value.accepted > 0 && (
                  <span
                    className="block h-full flex-none rounded-[4px] bg-black"
                    style={{ width: `${(bar.value.rate * 100).toFixed(1)}%` }}
                  />
                )}
                {bar.value.dismissed > 0 && (
                  <span className="block h-full flex-auto rounded-[4px] bg-gray-700" />
                )}
              </BarTip>
            )}
            <span className="text-right text-body-s tabular-nums">
              {bar.hidden ? (
                adminCopy.hidden
              ) : (
                <>
                  <strong>{formatPercent(bar.value.rate)}</strong> {adminCopy.positionRate}
                </>
              )}
            </span>
          </div>
        );
      })}
    </figure>
  );
}
