// A small in-memory rate limit for /api/funnel (D136): N events a minute per key. The key is
// the caller's IP, used only here and never stored or logged. One process only; a shared
// limit is needed before running several app servers.

export type RateLimiter = (key: string, now?: number) => boolean;

export function createRateLimiter(limit: number, windowMs = 60_000, maxKeys = 10_000): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return (key, now = Date.now()) => {
    const current = windows.get(key);
    if (!current || now - current.start >= windowMs) {
      // Keep memory bounded: drop the oldest keys when there are too many.
      if (!current && windows.size >= maxKeys) {
        const oldest = windows.keys().next().value;
        if (oldest !== undefined) windows.delete(oldest);
      }
      windows.delete(key);
      windows.set(key, { start: now, count: 1 });
      return true;
    }
    if (current.count >= limit) return false;
    current.count += 1;
    return true;
  };
}
