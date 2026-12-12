import { describe, expect, it } from "vitest";
import {
  axisMax,
  BAR_STEP,
  matrixShade,
  PIE_LAYOUT,
  pieSlices,
  placePieLabels,
  showsBarLabel,
  slicePath,
} from "./charts";
import { contrastRatio } from "./contrast";

describe("bar chart axis and labels (PRD 0002 req. 24)", () => {
  it("rounds the maximum up to the next 30 (days) or 100 (weeks)", () => {
    expect(axisMax([12, 61, 40], BAR_STEP.day)).toBe(90);
    expect(axisMax([60], BAR_STEP.day)).toBe(60);
    expect(axisMax([101, 20], BAR_STEP.week)).toBe(200);
  });

  it("is one step for an empty period", () => {
    expect(axisMax([], BAR_STEP.day)).toBe(30);
    expect(axisMax([0, 0], BAR_STEP.week)).toBe(100);
  });

  it("labels every bar, every 5th or every 2nd, always the last one", () => {
    const shown = (count: number, every: number) =>
      Array.from({ length: count }, (_, i) => i).filter((i) => showsBarLabel(i, count, every));
    expect(shown(7, 1)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(shown(30, 5)).toEqual([4, 9, 14, 19, 24, 29]);
    expect(shown(5, 2)).toEqual([0, 2, 4]);
  });
});

describe("pie slices (req. 25)", () => {
  it("starts at 12 o'clock, goes clockwise and skips empty sources", () => {
    const slices = pieSlices([1, 0, 1, 2]);
    expect(slices.map((s) => s.index)).toEqual([0, 2, 3]);
    expect(slices[0].start).toBeCloseTo(-Math.PI / 2);
    expect(slices[0].end).toBeCloseTo(0); // a quarter: 3 o'clock
    expect(slices[2].end).toBeCloseTo((3 * Math.PI) / 2);
    expect(slices.reduce((sum, s) => sum + s.fraction, 0)).toBeCloseTo(1);
  });

  it("has no slices when nothing was saved", () => {
    expect(pieSlices([0, 0, 0])).toEqual([]);
  });

  it("draws a lone slice as a full circle", () => {
    const [only] = pieSlices([0, 5]);
    expect(slicePath(100, 100, 96, only)).toContain("A 96 96 0 1 1 100 196");
  });
});

describe("pie label placement: labels never overlap (req. 25)", () => {
  const { gap, top, bottom } = PIE_LAYOUT;

  function check(values: number[]) {
    const slices = pieSlices(values);
    const labels = placePieLabels(slices);
    expect(labels).toHaveLength(slices.length);
    for (const side of ["left", "right"] as const) {
      const ys = labels
        .filter((l) => l.side === side)
        .map((l) => l.y)
        .sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++)
        expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(gap - 0.01);
      for (const y of ys) {
        expect(y).toBeGreaterThanOrEqual(top);
        expect(y).toBeLessThanOrEqual(bottom);
      }
    }
    for (const label of labels) {
      const slice = slices.find((s) => s.index === label.index)!;
      expect(label.side).toBe(Math.cos(slice.mid) >= 0 ? "right" : "left");
    }
  }

  it("spreads tiny neighbouring slices apart", () => {
    check([1, 1, 1, 1, 96]);
    check([96, 1, 1, 1, 1]);
    check([30, 1, 1, 1, 30]);
  });

  it("holds for many random splits", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let run = 0; run < 500; run++) {
      check(Array.from({ length: 5 }, () => (random() < 0.2 ? 0 : random() ** 3 * 100)));
    }
  });
});

describe("matrix shading (req. 38, D53)", () => {
  it("is 0.12 + 0.78 × count ÷ max", () => {
    expect(matrixShade(4, 4).alpha).toBe(0.9);
    expect(matrixShade(1, 4).alpha).toBe(0.32);
    expect(matrixShade(2, 4).alpha).toBe(0.51);
    expect(matrixShade(4, 4).background).toBe("#191919");
  });

  it("uses white text only where it reads better than black (about 0.54 and up)", () => {
    expect(matrixShade(1, 4).whiteText).toBe(false);
    expect(matrixShade(2, 4).whiteText).toBe(false); // 0.51: white would be 3.9:1
    expect(matrixShade(5, 8).whiteText).toBe(true); // 0.61
    expect(matrixShade(4, 4).whiteText).toBe(true);
  });

  it("keeps every cell's text at 4.5:1 or more", () => {
    for (let count = 1; count <= 40; count++) {
      const shade = matrixShade(count, 40);
      const text = shade.whiteText ? "#ffffff" : "#000000";
      expect(contrastRatio(text, shade.background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("shows · for zero", () => {
    expect(matrixShade(0, 5)).toMatchObject({ text: "·", alpha: 0, whiteText: false });
  });
});
