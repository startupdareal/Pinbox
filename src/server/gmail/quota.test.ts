import { describe, expect, it } from "vitest";
import {
  createQuotaPacer,
  FULL_FORMAT_UNITS,
  GMAIL_BURST_UNITS,
  GMAIL_QUOTA_UNITS,
  GMAIL_UNITS_PER_MINUTE_LIMIT,
  GMAIL_UNITS_PER_SECOND,
  METADATA_FORMAT_UNITS,
  quotaPacerFor,
  quotaUnits,
} from "./quota";

/** A pacer on a fake clock: sleeping moves the clock forward. */
function fakeClock(unitsPerSecond = 100, burst = 100) {
  let t = 0;
  const sleeps: number[] = [];
  const pacer = createQuotaPacer({
    unitsPerSecond,
    burst,
    now: () => t,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
  });
  return {
    pacer,
    sleeps,
    advance: (ms: number) => void (t += ms),
    elapsed: () => t,
  };
}

describe("quota pacer", () => {
  it("lets a burst through, then holds the rate", async () => {
    const { pacer, sleeps, elapsed } = fakeClock(100, 100);
    // 30 thread fetches at 10 units: 300 units. 100 go at once, 200 more take 2 s.
    for (let i = 0; i < 30; i++) await pacer.take(10);
    // The first 10 go at once (the burst); each of the other 20 waits 100 ms.
    expect(sleeps).toHaveLength(20);
    expect(elapsed()).toBe(2000);
  });

  it("serves concurrent callers in order without overspending", async () => {
    const { pacer, elapsed } = fakeClock(100, 0);
    await Promise.all(Array.from({ length: 10 }, () => pacer.take(10)));
    // 100 units at 100/s with no burst: the last caller waits a full second.
    expect(elapsed()).toBeGreaterThanOrEqual(1000);
  });

  it("refills over time, up to the burst", async () => {
    const { pacer, sleeps, advance } = fakeClock(100, 100);
    await pacer.take(100);
    advance(60_000); // a quiet minute refills only to the burst size
    await pacer.take(100);
    expect(sleeps).toEqual([]);
    await pacer.take(10);
    expect(sleeps).toEqual([100]);
  });

  it("pause makes the next request wait", async () => {
    const { pacer, sleeps } = fakeClock(100, 100);
    pacer.pause(2000);
    await pacer.take(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(2000);
  });

  it("keeps a full minute, burst included, under the per-user limit", () => {
    expect(GMAIL_UNITS_PER_SECOND * 60 + GMAIL_BURST_UNITS).toBeLessThan(
      GMAIL_UNITS_PER_MINUTE_LIMIT,
    );
    expect(GMAIL_QUOTA_UNITS["threads.get"]).toBe(10);
  });

  it("charges gets at the measured cost and everything else as documented", () => {
    expect(quotaUnits("threads.get")).toBe(FULL_FORMAT_UNITS);
    expect(quotaUnits("threads.get", "full")).toBe(120);
    expect(quotaUnits("messages.get", "full")).toBe(120);
    expect(quotaUnits("threads.get", "metadata")).toBe(METADATA_FORMAT_UNITS);
    expect(quotaUnits("messages.get", "minimal")).toBe(25);
    expect(quotaUnits("threads.list")).toBe(10);
    expect(quotaUnits("users.getProfile")).toBe(1);
  });

  it("shares one pacer per user", () => {
    expect(quotaPacerFor("u1")).toBe(quotaPacerFor("u1"));
    expect(quotaPacerFor("u1")).not.toBe(quotaPacerFor("u2"));
  });
});
