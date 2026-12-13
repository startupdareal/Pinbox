import { describe, expect, it } from "vitest";
import { minGroup } from "./min-group";
import { providerRows } from "./quality";
import { notStaff } from "./staff-sql";
import { metricWindow, parseAdminPeriod } from "./time";
import { median } from "./value";
import { seriesWeeks } from "./weekly";

describe("minGroup (D139)", () => {
  it("hides anything under 10 people", () => {
    expect(minGroup(9, 0.5)).toEqual({ hidden: true });
    expect(minGroup(0, 0)).toEqual({ hidden: true });
    expect(minGroup(10, 0.5)).toEqual({ hidden: false, value: 0.5 });
  });
});

describe("notStaff (D162)", () => {
  it("builds the exclusion for a column, and refuses anything else", () => {
    expect(notStaff("f.user_id").sql).toBe(
      "NOT EXISTS (SELECT 1 FROM staff_members sm WHERE sm.user_id = f.user_id)",
    );
    expect(() => notStaff("f.user_id); DROP TABLE users; --")).toThrow();
    expect(() => notStaff("user_id")).toThrow();
  });
});

describe("providerRows (req. 18)", () => {
  const numbers = () => ({ failedRate: 0.1, hitRate: 0.9 });

  it("keeps providers with 10+ users, pools the rest and hides a small pool", () => {
    const rows = providerRows(
      [
        { provider: "GEMINI", users: 4 },
        { provider: "ANTHROPIC", users: 12 },
        { provider: "OLLAMA", users: 3 },
        { provider: "OPENAI", users: 11 },
      ],
      numbers,
    );
    expect(rows.map((r) => [r.provider, r.row.hidden])).toEqual([
      ["ANTHROPIC", false],
      ["OPENAI", false],
      ["OTHERS", true],
    ]);
  });

  it("shows the pool once it reaches 10", () => {
    const rows = providerRows(
      [
        { provider: "GEMINI", users: 6 },
        { provider: "OLLAMA", users: 5 },
      ],
      numbers,
    );
    expect(rows).toEqual([
      { provider: "OTHERS", row: { hidden: false, value: { users: 11, ...numbers() } } },
    ]);
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("parseAdminPeriod and metricWindow", () => {
  it("accepts 7, 30 and 90 days, defaulting to 30", () => {
    expect(parseAdminPeriod("7")).toBe(7);
    expect(parseAdminPeriod(["90"])).toBe(90);
    expect(parseAdminPeriod("15")).toBe(30);
    expect(parseAdminPeriod(undefined)).toBe(30);
  });

  it("uses São Paulo days and Monday weeks", () => {
    // Monday 14/12 at 01:00 in São Paulo is still Sunday 13/12 there at 02:59 UTC.
    const w = metricWindow(new Date("2026-12-14T02:59:00Z"), 7);
    expect(w.today).toBe("2026-12-13");
    expect(w.weekDay).toBe("2026-12-07");
    expect(w.periodFromDay).toBe("2026-12-07");
    expect(w.weekStart.toISOString()).toBe("2026-12-07T03:00:00.000Z");
    const weeks = seriesWeeks(w);
    expect(weeks).toHaveLength(12);
    expect(weeks.at(-1)).toBe("2026-12-07");
    expect(weeks[0]).toBe("2026-09-21");
  });
});
