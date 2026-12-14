import { describe, expect, it, vi } from "vitest";
import type { AdminMetrics } from "./metrics";
import type { AdminPeriod } from "./time";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("../db", () => ({ getDb: vi.fn() }));
vi.mock("./staff", () => ({ staffAccess: vi.fn() }));

const { loadKpis } = await import("./kpis");

const staff = { userId: "s1", memberId: "m1", name: "Ana", role: "SUPPORT" as const };

describe("loadKpis (PRD 0006 req. 21, D150)", () => {
  it("logs every view, but computes once per period inside the cache", async () => {
    const log: string[] = [];
    const access = vi.fn(async (_s, action: string, _t, load: () => Promise<unknown>) => {
      log.push(action); // written before the numbers are loaded
      return load();
    });
    const compute = vi.fn(async (period: AdminPeriod) => ({
      period,
      computedAt: new Date(Date.UTC(2026, 11, 16, 12, 40)).toISOString(),
    }));
    // The cache: one computation per period, like "use cache" within ten minutes.
    const cache = new Map<AdminPeriod, Promise<AdminMetrics>>();
    const metrics = (period: AdminPeriod) => {
      if (!cache.has(period)) cache.set(period, compute(period) as Promise<AdminMetrics>);
      return cache.get(period)!;
    };
    const deps = { access: access as never, metrics };

    const first = await loadKpis(staff, 30, deps);
    const second = await loadKpis(staff, 30, deps);
    expect(log).toEqual(["VIEW_KPIS", "VIEW_KPIS"]);
    expect(compute).toHaveBeenCalledTimes(1);
    // "Atualizado às" is when the numbers were computed, not when they were viewed.
    expect(second.computedAt).toBe(first.computedAt);

    await loadKpis(staff, 7, deps);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("returns nothing when the log row can't be written", async () => {
    const compute = vi.fn();
    const access = vi.fn(async () => {
      throw new Error("db down");
    });
    await expect(
      loadKpis(staff, 30, { access: access as never, metrics: compute }),
    ).rejects.toThrow();
    expect(compute).not.toHaveBeenCalled();
  });
});
