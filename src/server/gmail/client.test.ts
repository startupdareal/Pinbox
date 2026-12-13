import { describe, expect, it, vi } from "vitest";
import { createLogger, type LogLevel } from "../log";
import {
  createGmailClient,
  createLimiter,
  GmailApiError,
  parseRetryAfter,
  type GmailClientDeps,
} from "./client";
import { GMAIL_API_BASE, GmailWriteBlockedError } from "./guard";

const TOKEN = "ya29.secret-access-token";

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const PROFILE = { emailAddress: "ana@example.com", historyId: "1234", messagesTotal: 10 };

function setup(replies: (Response | Error)[], overrides: Partial<GmailClientDeps> = {}) {
  const queue = [...replies];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const next = queue.shift();
    if (!next) throw new Error("no more scripted replies");
    if (next instanceof Error) throw next;
    return next;
  });
  const lines: { line: string; level: LogLevel }[] = [];
  const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
  const getAccessToken = vi.fn(async () => TOKEN);
  const pacer = {
    take: vi.fn<(units: number) => Promise<void>>(async () => {}),
    pause: vi.fn<(ms: number) => void>(),
  };
  const client = createGmailClient("user-1", {
    fetch,
    sleep,
    getAccessToken,
    pacer,
    random: () => 0,
    log: createLogger({ level: "debug", sink: (line, level) => lines.push({ line, level }) }),
    ...overrides,
  });
  const urls = () => fetch.mock.calls.map(([url]) => String(url));
  return { client, fetch, sleep, getAccessToken, pacer, lines, urls };
}

describe("quota pacing", () => {
  it("spends each method's quota units before every attempt, retries included", async () => {
    const { client, pacer } = setup([
      json(200, PROFILE),
      json(200, { threads: [] }),
      json(503, {}),
      json(200, { id: "ab", threadId: "ab" }),
      json(200, { history: [], historyId: "1" }),
    ]);
    await client.getProfile();
    await client.listThreads();
    await client.getThread("ab");
    await client.listHistory({ startHistoryId: "1" });
    // getThread defaults to "full", charged at the measured 120 units, per attempt.
    expect(pacer.take.mock.calls.map(([units]) => units)).toEqual([1, 10, 120, 120, 2]);
  });

  it("counts every attempt for the admin area, retries and errors included (D146)", async () => {
    const countCall = vi.fn<(userId: string, units: number, ok: boolean) => void>();
    const { client } = setup([json(503, {}), json(200, PROFILE)], { countCall });
    await client.getProfile();
    expect(countCall.mock.calls).toEqual([
      ["user-1", 1, false],
      ["user-1", 1, true],
    ]);
  });

  it("charges metadata gets at their lower measured cost", async () => {
    const { client, pacer } = setup([
      json(200, { id: "ab", threadId: "ab" }),
      json(200, { id: "ab", threadId: "ab" }),
    ]);
    await client.getThread("ab", { format: "metadata" });
    await client.getMessage("ab", { format: "full" });
    expect(pacer.take.mock.calls.map(([units]) => units)).toEqual([25, 120]);
  });

  it("slows the whole user down after a rate limit", async () => {
    const { client, pacer } = setup([json(429, {}), json(200, PROFILE)]);
    await client.getProfile();
    expect(pacer.pause).toHaveBeenCalledWith(1000);
  });

  it("doesn't pause the user for other failures", async () => {
    const { client, pacer } = setup([json(503, {}), json(200, PROFILE)]);
    await client.getProfile();
    expect(pacer.pause).not.toHaveBeenCalled();
  });
});

describe("requests", () => {
  it("sends a GET with the bearer token and no redirects, and parses the answer", async () => {
    const { client, fetch } = setup([json(200, PROFILE)]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe(`${GMAIL_API_BASE}/profile`);
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("lists threads with the query and page token, and defaults to an empty list", async () => {
    const { client, urls } = setup([
      json(200, { threads: [{ id: "a1", historyId: "9" }], nextPageToken: "p2" }),
      json(200, { resultSizeEstimate: 0 }),
    ]);
    const q = "newer_than:30d -in:spam -in:trash -in:chats";
    await expect(client.listThreads({ q, maxResults: 100 })).resolves.toMatchObject({
      threads: [{ id: "a1", historyId: "9" }],
      nextPageToken: "p2",
    });
    await expect(client.listThreads({ q, pageToken: "p2" })).resolves.toMatchObject({
      threads: [],
    });

    const first = new URL(urls()[0]);
    expect(first.pathname).toBe("/gmail/v1/users/me/threads");
    expect(first.searchParams.get("q")).toBe(q);
    expect(first.searchParams.get("maxResults")).toBe("100");
    expect(new URL(urls()[1]).searchParams.get("pageToken")).toBe("p2");
  });

  it("gets a thread with repeated metadataHeaders", async () => {
    const thread = {
      id: "18c2f0a1",
      historyId: "77",
      messages: [
        {
          id: "18c2f0a1",
          threadId: "18c2f0a1",
          labelIds: ["INBOX"],
          payload: {
            mimeType: "multipart/alternative",
            headers: [{ name: "Subject", value: "Olá" }],
            parts: [{ mimeType: "text/plain", body: { size: 3, data: "T2zh" } }],
          },
        },
      ],
    };
    const { client, urls } = setup([json(200, thread)]);
    await expect(
      client.getThread("18c2f0a1", { format: "metadata", metadataHeaders: ["From", "Subject"] }),
    ).resolves.toEqual(thread);

    const url = new URL(urls()[0]);
    expect(url.pathname).toBe("/gmail/v1/users/me/threads/18c2f0a1");
    expect(url.searchParams.get("format")).toBe("metadata");
    expect(url.searchParams.getAll("metadataHeaders")).toEqual(["From", "Subject"]);
  });

  it("lists messages and gets one message", async () => {
    const { client, urls } = setup([
      json(200, { messages: [{ id: "ab", threadId: "cd" }] }),
      json(200, { id: "ab", threadId: "cd", snippet: "oi" }),
    ]);
    await expect(client.listMessages({ labelIds: ["SENT"] })).resolves.toMatchObject({
      messages: [{ id: "ab", threadId: "cd" }],
    });
    await expect(client.getMessage("ab")).resolves.toMatchObject({ snippet: "oi" });
    expect(new URL(urls()[0]).searchParams.getAll("labelIds")).toEqual(["SENT"]);
    expect(new URL(urls()[1]).pathname).toBe("/gmail/v1/users/me/messages/ab");
  });

  it("lists history from a historyId with repeated historyTypes", async () => {
    const page = {
      history: [{ id: "101", messagesAdded: [{ message: { id: "ab", threadId: "cd" } }] }],
      historyId: "120",
    };
    const { client, urls } = setup([json(200, page)]);
    await expect(
      client.listHistory({ startHistoryId: "100", historyTypes: ["messageAdded", "labelAdded"] }),
    ).resolves.toEqual(page);

    const url = new URL(urls()[0]);
    expect(url.pathname).toBe("/gmail/v1/users/me/history");
    expect(url.searchParams.get("startHistoryId")).toBe("100");
    expect(url.searchParams.getAll("historyTypes")).toEqual(["messageAdded", "labelAdded"]);
  });

  it.each(["send", "batchDelete", "abc/modify", "../labels", ""])(
    "refuses id %j before anything is sent",
    async (id) => {
      const { client, fetch } = setup([]);
      await expect(client.getMessage(id)).rejects.toThrow(GmailWriteBlockedError);
      await expect(client.getThread(id)).rejects.toThrow(GmailWriteBlockedError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("rejects an answer with the wrong shape", async () => {
    const { client } = setup([json(200, { threads: "nope" })]);
    await expect(client.listThreads()).rejects.toMatchObject({ kind: "INVALID_RESPONSE" });
  });

  it("rejects an answer that isn't JSON, without retrying", async () => {
    const { client, fetch } = setup([new Response("<html>", { status: 200 })]);
    await expect(client.getProfile()).rejects.toMatchObject({ kind: "INVALID_RESPONSE" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("retries", () => {
  it("backs off exponentially on 429 and 5xx, then succeeds", async () => {
    const { client, sleep, fetch } = setup([
      json(429, {}),
      json(503, {}),
      json(500, {}),
      json(200, PROFILE),
    ]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000]);
  });

  it("adds jitter and caps the delay", async () => {
    const replies = Array.from({ length: 7 }, () => json(503, {}));
    const { client, sleep } = setup([...replies, json(200, PROFILE)], {
      random: () => 0.5,
      maxRetries: 7,
    });
    await client.getProfile();
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([
      1500, 2500, 4500, 8500, 16500, 32000, 32000,
    ]);
  });

  it("gives up after maxRetries with UNAVAILABLE", async () => {
    const replies = Array.from({ length: 6 }, () => json(502, {}));
    const { client, fetch } = setup(replies);
    const error = await client.getProfile().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GmailApiError);
    expect(error).toMatchObject({ kind: "UNAVAILABLE", status: 502, retryable: true });
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it("retries network failures and timeouts", async () => {
    const { client, fetch } = setup([
      new TypeError("fetch failed"),
      new DOMException("timed out", "TimeoutError"),
      json(200, PROFILE),
    ]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("waits at least as long as Retry-After says", async () => {
    const { client, sleep } = setup([json(429, {}, { "retry-after": "3" }), json(200, PROFILE)]);
    await client.getProfile();
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it("waits as long as Retry-After says, up to 10 minutes, and pauses the whole user", async () => {
    const { client, sleep, pacer } = setup([
      json(429, {}, { "retry-after": "120" }),
      json(200, PROFILE),
    ]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);
    expect(sleep).toHaveBeenCalledWith(120_000);
    expect(pacer.pause).toHaveBeenCalledWith(120_000);
  });

  it("stops at once when Gmail asks for more than 10 minutes", async () => {
    const { client, sleep } = setup([json(429, {}, { "retry-after": "900" })]);
    await expect(client.getProfile()).rejects.toMatchObject({
      kind: "RATE_LIMITED",
      retryAfterMs: 900_000,
    });
    expect(sleep).not.toHaveBeenCalled();
  });

  it('reads the time from Gmail\'s "Retry after" message, and only that', async () => {
    const at = new Date(Date.now() + 5 * 60_000).toISOString();
    const { client, sleep, lines } = setup([
      json(403, {
        error: {
          code: 403,
          message: `User-rate limit exceeded.  Retry after ${at}`,
          errors: [{ reason: "rateLimitExceeded", domain: "usageLimits" }],
        },
      }),
      json(200, PROFILE),
    ]);
    await client.getProfile();
    const waited = sleep.mock.calls[0][0];
    expect(waited).toBeGreaterThan(4 * 60_000);
    expect(waited).toBeLessThanOrEqual(5 * 60_000);
    const [retry] = lines.map(({ line }) => JSON.parse(line) as Record<string, unknown>);
    expect(retry).toMatchObject({ reason: "rateLimitExceeded", status: 403 });
    expect(JSON.stringify(lines)).not.toContain("User-rate limit");
  });

  it("waits out a per-minute quota for a full minute", async () => {
    const { client, sleep } = setup([
      json(403, {
        error: {
          status: "PERMISSION_DENIED",
          errors: [{ reason: "rateLimitExceeded", domain: "usageLimits" }],
          details: [
            {
              reason: "RATE_LIMIT_EXCEEDED",
              metadata: {
                quota_limit: "totalQueryCostPerMinutePerUser",
                quota_unit: "1/min/{project}/{user}",
              },
            },
          ],
        },
      }),
      json(200, PROFILE),
    ]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);
    const waited = sleep.mock.calls[0][0];
    expect(waited).toBeGreaterThan(59_000);
    expect(waited).toBeLessThanOrEqual(60_000);
  });

  it("keeps the reason code on 429s too", async () => {
    const { client } = setup(
      Array.from({ length: 6 }, () =>
        json(429, { error: { errors: [{ reason: "rateLimitExceeded" }] } }),
      ),
    );
    await expect(client.getProfile()).rejects.toMatchObject({
      kind: "RATE_LIMITED",
      reason: "rateLimitExceeded",
    });
  });

  it("treats Gmail's 403 rate-limit reasons as rate limits", async () => {
    const limited = (reason: string) =>
      json(403, { error: { code: 403, errors: [{ reason }], message: "Rate Limit Exceeded" } });
    const { client, fetch } = setup([
      limited("userRateLimitExceeded"),
      limited("rateLimitExceeded"),
      json(200, PROFILE),
    ]);
    await expect(client.getProfile()).resolves.toEqual(PROFILE);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    [401, {}, "UNAUTHORIZED"],
    [403, { error: { errors: [{ reason: "forbidden" }] } }, "FORBIDDEN"],
    [403, "not json", "FORBIDDEN"],
    [404, {}, "NOT_FOUND"],
    [400, {}, "BAD_REQUEST"],
  ])("does not retry HTTP %i (%j) → %s", async (status, body, kind) => {
    const { client, fetch, sleep } = setup([json(status, body)]);
    const error = await client.getProfile().catch((e: unknown) => e);
    expect(error).toMatchObject({ kind, status, retryable: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each([
    [{ error: { errors: [{ reason: "accessNotConfigured" }] } }, "accessNotConfigured"],
    [
      {
        error: {
          details: [
            { "@type": "type.googleapis.com/google.rpc.Help" },
            { reason: "SERVICE_DISABLED" },
          ],
        },
      },
      "SERVICE_DISABLED",
    ],
    [{ error: { errors: [{ reason: "Mail from ana@x.com: <b>hi</b>" }] } }, undefined],
    ["not json", undefined],
  ])("keeps Google's 403 reason code when it looks like one (%j)", async (body, reason) => {
    const { client } = setup([json(403, body)]);
    const error = (await client.getProfile().catch((e: unknown) => e)) as GmailApiError;
    expect(error).toMatchObject({ kind: "FORBIDDEN", reason });
    expect(error.message).toBe(
      `Gmail users.getProfile failed: FORBIDDEN (HTTP 403${reason ? `, ${reason}` : ""}).`,
    );
  });

  it("asks for the access token on every attempt (a long backoff can outlast it)", async () => {
    const { client, getAccessToken } = setup([json(503, {}), json(200, PROFILE)]);
    await client.getProfile();
    expect(getAccessToken).toHaveBeenCalledTimes(2);
    expect(getAccessToken).toHaveBeenCalledWith("user-1");
  });

  it("logs retries without the token, the URL query or the response body", async () => {
    const { client, lines } = setup([
      json(429, { error: { message: "secret body text" } }),
      json(200, PROFILE),
    ]);
    await client.listThreads({ q: "from:boss@example.com" });
    expect(lines).toHaveLength(1);
    const [{ line, level }] = lines;
    expect(level).toBe("warn");
    expect(JSON.parse(line)).toMatchObject({
      msg: "gmail request retry",
      endpoint: "threads.list",
      kind: "RATE_LIMITED",
      status: 429,
      attempt: 1,
      delayMs: 1000,
    });
    expect(line).not.toContain(TOKEN);
    expect(line).not.toContain("boss@example.com");
    expect(line).not.toContain("secret body text");
  });

  it("puts no token or URL in error messages", async () => {
    const { client } = setup([json(404, {})]);
    const error = (await client.getThread("abc").catch((e: unknown) => e)) as Error;
    expect(error.message).toBe("Gmail threads.get failed: NOT_FOUND (HTTP 404).");
  });
});

describe("concurrency", () => {
  it("runs at most maxConcurrent requests at once", async () => {
    let inFlight = 0;
    let peak = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return json(200, { id: "ab", threadId: "ab" });
    });
    const client = createGmailClient("user-1", {
      fetch,
      getAccessToken: async () => TOKEN,
      pacer: { take: async () => {}, pause: () => {} },
      maxConcurrent: 3,
    });
    const ids = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "aa"];
    await Promise.all(ids.map((id) => client.getMessage(id)));
    expect(fetch).toHaveBeenCalledTimes(10);
    expect(peak).toBe(3);
  });

  it("never runs more than the limit, even when new work arrives as a slot frees up", async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    const task = async () => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
    };
    const first = Array.from({ length: 4 }, () => limit(task));
    // Queue more work in the same microtask turns as the first tasks finish.
    const later = first.map((p) => p.then(() => limit(task)));
    await Promise.all([...first, ...later]);
    expect(peak).toBe(2);
  });

  it("frees the slot when a task fails", async () => {
    const limit = createLimiter(1);
    await expect(limit(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(limit(async () => "ok")).resolves.toBe("ok");
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and HTTP dates", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(parseRetryAfter("5", now)).toBe(5000);
    expect(parseRetryAfter("Wed, 09 Dec 2026 12:00:30 GMT", now)).toBe(30_000);
    expect(parseRetryAfter("Wed, 09 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(parseRetryAfter("soon", now)).toBeUndefined();
    expect(parseRetryAfter(null, now)).toBeUndefined();
  });
});
