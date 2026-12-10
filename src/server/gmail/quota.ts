// Paces Gmail requests by quota units, per user (task 4.2, revised after the first real
// import hit the limit).
//
// Each Gmail method costs a fixed number of quota units, and Google limits units per user
// per minute. Gmail's docs say 15,000 a minute, but the real limit is per Cloud project:
// ours reported 6,000 (`totalQueryCostPerMinutePerUser`) when the first real import hit
// it. Limiting requests in flight doesn't limit the rate: at ~100 ms a request, four at a
// time is ~40 threads.get a second, 400 units. So every request first takes its units
// from a per-user bucket that refills at GMAIL_UNITS_PER_SECOND.

/** Quota cost per method, from Gmail's usage-limits page. */
export const GMAIL_QUOTA_UNITS = {
  "users.getProfile": 1,
  "threads.list": 10,
  "threads.get": 10,
  "messages.list": 5,
  "messages.get": 5,
  "history.list": 2,
} as const;
export type GmailEndpoint = keyof typeof GMAIL_QUOTA_UNITS;

/**
 * What Google actually charges for a `threads.get` or `messages.get`; the docs list 10.
 * Measured on 2026-12-10 against the 6,000-unit minute, on threads of ~1.1 messages:
 * - "full" (Gmail's default, with bodies): 50 fetches used up the minute, so ~120 each;
 * - "metadata": 200 in a minute were fine, and ~250 hit the limit, so ~24 each.
 */
export const FULL_FORMAT_UNITS = 120;
export const METADATA_FORMAT_UNITS = 25;

/** Units to reserve for one request. `format` matters for the two get methods. */
export function quotaUnits(
  endpoint: GmailEndpoint,
  format?: "full" | "metadata" | "minimal",
): number {
  const isGet = endpoint === "threads.get" || endpoint === "messages.get";
  if (!isGet) return GMAIL_QUOTA_UNITS[endpoint];
  return (format ?? "full") === "full" ? FULL_FORMAT_UNITS : METADATA_FORMAT_UNITS;
}

/** The lowest per-user limit seen: 6,000 units a minute. */
export const GMAIL_UNITS_PER_MINUTE_LIMIT = 6_000;
/** 60% of that (3,600 a minute): room for bursts, other jobs and clock drift. */
export const GMAIL_UNITS_PER_SECOND = 60;
/** Units that may be spent at once after a quiet spell. */
export const GMAIL_BURST_UNITS = 100;

export type QuotaPacer = {
  /** Waits until `units` may be spent, then spends them. FIFO: callers are served in order. */
  take(units: number): Promise<void>;
  /** Gmail said "slow down" anyway: everyone waits about `ms` before the next request. */
  pause(ms: number): void;
};

export type PacerOptions = {
  unitsPerSecond: number;
  burst: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export function createQuotaPacer({
  unitsPerSecond,
  burst,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: PacerOptions): QuotaPacer {
  const perMs = unitsPerSecond / 1000;
  let tokens = burst;
  let last = now();

  const refill = () => {
    const t = now();
    tokens = Math.min(burst, tokens + (t - last) * perMs);
    last = t;
  };

  return {
    async take(units) {
      refill();
      // Reserve now (the balance may go negative), so later callers queue behind us.
      tokens -= units;
      if (tokens < 0) await sleep(Math.ceil(-tokens / perMs));
    },
    pause(ms) {
      refill();
      tokens = Math.min(tokens, -ms * perMs);
    },
  };
}

// One pacer per user in this process: the first sync and the per-thread jobs for the same
// user share it. (Several worker processes would each get their own; the MVP runs one.)
const pacers = new Map<string, QuotaPacer>();

export function quotaPacerFor(userId: string): QuotaPacer {
  let pacer = pacers.get(userId);
  if (!pacer) {
    pacer = createQuotaPacer({ unitsPerSecond: GMAIL_UNITS_PER_SECOND, burst: GMAIL_BURST_UNITS });
    pacers.set(userId, pacer);
  }
  return pacer;
}
