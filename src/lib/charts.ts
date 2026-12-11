// Geometry for the Stats charts (PRD 0002 req. 24, 25, 38): the bar axis, the pie's slices
// and label placement, and the matrix shading. Pure functions, unit-tested; the components
// only draw what these return.

import { contrastRatio } from "./contrast";

// ─── Bar chart (req. 24) ────────────────────────────────────────────────────

/** Days use steps of 30 minutes, weeks steps of 100. */
export const BAR_STEP = { day: 30, week: 100 } as const;

/** The y-axis maximum: the next multiple of `step` at or above the highest bar, never 0. */
export function axisMax(values: readonly number[], step: number): number {
  const top = Math.max(0, ...values);
  return Math.max(step, Math.ceil(top / step) * step);
}

/**
 * Whether bar `index` of `count` gets an x label, one every `every` bars counted back from
 * the last, so the last bar always has one (7 dias: every bar; 30 dias: every 5th; weeks:
 * every 2nd).
 */
export function showsBarLabel(index: number, count: number, every: number): boolean {
  return (count - 1 - index) % every === 0;
}

// ─── Pie (req. 25) ──────────────────────────────────────────────────────────

export type PieSlice = {
  index: number;
  value: number;
  fraction: number;
  /** Angles in radians; −π/2 is 12 o'clock and they grow clockwise (SVG's y points down). */
  start: number;
  end: number;
  mid: number;
};

/** Slices in the given order, from 12 o'clock clockwise. Zero values get no slice. */
export function pieSlices(values: readonly number[]): PieSlice[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total <= 0) return [];
  let angle = -Math.PI / 2;
  const slices: PieSlice[] = [];
  values.forEach((value, index) => {
    if (value <= 0) return;
    const fraction = value / total;
    const start = angle;
    const end = angle + fraction * 2 * Math.PI;
    slices.push({ index, value, fraction, start, end, mid: (start + end) / 2 });
    angle = end;
  });
  return slices;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The SVG path of one slice; a single slice is the whole circle. */
export function slicePath(cx: number, cy: number, r: number, slice: PieSlice): string {
  if (slice.fraction >= 0.9999) {
    return `M ${cx} ${round(cy - r)} A ${r} ${r} 0 1 1 ${cx} ${round(cy + r)} A ${r} ${r} 0 1 1 ${cx} ${round(cy - r)} Z`;
  }
  const x0 = round(cx + r * Math.cos(slice.start));
  const y0 = round(cy + r * Math.sin(slice.start));
  const x1 = round(cx + r * Math.cos(slice.end));
  const y1 = round(cy + r * Math.sin(slice.end));
  const large = slice.end - slice.start > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
}

export type PieLabel = {
  index: number;
  /** Labels go on the side of the slice's mid-angle. */
  side: "left" | "right";
  /** Where the label's first line sits. */
  x: number;
  y: number;
  /** The leader line: from the slice's edge, out, then across to the label. */
  line: [number, number][];
};

export type PieLayout = {
  cx: number;
  cy: number;
  r: number;
  /** The smallest vertical distance between two labels on the same side (two lines of text). */
  gap: number;
  /** Labels stay between these y values. */
  top: number;
  bottom: number;
  /** How far the label column is from the circle's edge. */
  offset: number;
};

export const PIE_LAYOUT: PieLayout = {
  cx: 100,
  cy: 100,
  r: 96,
  gap: 34,
  top: 0,
  bottom: 210,
  offset: 128,
};

/**
 * Direct labels (req. 25): each on the side of its slice's mid-angle, at the height of the
 * mid-angle, then pushed apart vertically so that two labels on one side are never closer
 * than `gap`, and kept between `top` and `bottom`.
 */
export function placePieLabels(slices: readonly PieSlice[], layout = PIE_LAYOUT): PieLabel[] {
  const { cx, cy, r, gap, top, bottom, offset } = layout;
  const placed = slices.map((slice) => ({
    slice,
    side: Math.cos(slice.mid) >= 0 ? ("right" as const) : ("left" as const),
    y: cy + (r + 16) * Math.sin(slice.mid),
  }));

  for (const side of ["left", "right"] as const) {
    const group = placed.filter((p) => p.side === side).sort((a, b) => a.y - b.y);
    if (group.length === 0) continue;
    // Down: never above `top`, never closer than `gap` to the one above.
    group[0].y = Math.max(top, group[0].y);
    for (let i = 1; i < group.length; i++) group[i].y = Math.max(group[i].y, group[i - 1].y + gap);
    // Up, if the last one went past `bottom`.
    const last = group.length - 1;
    group[last].y = Math.min(group[last].y, bottom);
    for (let i = last - 1; i >= 0; i--) group[i].y = Math.min(group[i].y, group[i + 1].y - gap);
  }

  return placed.map(({ slice, side, y }) => {
    const right = side === "right";
    const x = right ? cx + offset : cx - offset;
    const edge: [number, number] = [
      round(cx + (r + 2) * Math.cos(slice.mid)),
      round(cy + (r + 2) * Math.sin(slice.mid)),
    ];
    const elbow: [number, number] = [round(cx + (r + 16) * Math.cos(slice.mid)), round(y)];
    const end: [number, number] = [right ? x - 6 : x + 6, round(y)];
    return { index: slice.index, side, x, y: round(y), line: [edge, elbow, end] };
  });
}

// ─── Matrix (req. 38) ───────────────────────────────────────────────────────

export type MatrixShade = {
  /** The count, or "·" for zero. */
  text: string;
  /** Black at this opacity; 0 for an empty cell, which is #F9F9F9 instead. */
  alpha: number;
  /** The cell's color on white, as hex: for the contrast check. */
  background: string;
  /**
   * White or black text, whichever contrasts more with the cell (D53). The PRD's "white
   * above 0.45" would put white on gray at 3.4:1; this switches at about 0.54, where both
   * pass 4.5:1.
   */
  whiteText: boolean;
};

/** A cell of "Onde a IA erra": opacity 0.12 + 0.78 × count ÷ max cell. */
export function matrixShade(count: number, max: number): MatrixShade {
  if (count <= 0) return { text: "·", alpha: 0, background: "#f9f9f9", whiteText: false };
  const alpha = Math.round((0.12 + (0.78 * count) / Math.max(1, max)) * 100) / 100;
  const channel = Math.round(255 * (1 - alpha))
    .toString(16)
    .padStart(2, "0");
  const background = `#${channel}${channel}${channel}`;
  const whiteText = contrastRatio("#ffffff", background) > contrastRatio("#000000", background);
  return { text: String(count), alpha, background, whiteText };
}
