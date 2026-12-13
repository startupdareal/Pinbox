import { z } from "zod";
import { getGoogleAccessToken } from "../auth/google-tokens";
import { log as rootLog, type Logger } from "../log";
import { assertReadOnlyGmailRequest, GMAIL_API_BASE } from "./guard";
import { countGmailCall } from "./usage";
import { quotaPacerFor, quotaUnits, type GmailEndpoint, type QuotaPacer } from "./quota";

// The one way Pinbox talks to Gmail: GET requests to a short list of read endpoints
// (PRD req. 8). Every request passes assertReadOnlyGmailRequest before it is sent.
//
// - Retries 429, 5xx, Gmail's 403 rate-limit answers and network failures with
//   exponential backoff and jitter, honouring Retry-After.
// - Paces requests by Gmail quota units, shared per user (quota.ts), so a user stays
//   under Gmail's 250 units a second; at most `maxConcurrent` requests are in flight.
// - Never logs tokens, message content or response bodies.

// ---------------------------------------------------------------------------
// Response shapes: only the fields Pinbox reads.

export type GmailMessagePart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailMessagePart[];
};

const messagePartSchema: z.ZodType<GmailMessagePart> = z.lazy(() =>
  z.object({
    partId: z.string().optional(),
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
    body: z
      .object({
        size: z.number().optional(),
        data: z.string().optional(),
        attachmentId: z.string().optional(),
      })
      .optional(),
    parts: z.array(messagePartSchema).optional(),
  }),
);

const messageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).optional(),
  snippet: z.string().optional(),
  historyId: z.string().optional(),
  internalDate: z.string().optional(),
  sizeEstimate: z.number().optional(),
  payload: messagePartSchema.optional(),
});
export type GmailMessage = z.infer<typeof messageSchema>;

const threadSchema = z.object({
  id: z.string(),
  historyId: z.string().optional(),
  messages: z.array(messageSchema).optional(),
});
export type GmailThread = z.infer<typeof threadSchema>;

const profileSchema = z.object({
  emailAddress: z.string(),
  historyId: z.string(),
  messagesTotal: z.number().optional(),
  threadsTotal: z.number().optional(),
});
export type GmailProfile = z.infer<typeof profileSchema>;

const threadListSchema = z.object({
  threads: z
    .array(z.object({ id: z.string(), historyId: z.string().optional() }))
    .optional()
    .default([]),
  nextPageToken: z.string().optional(),
  resultSizeEstimate: z.number().optional(),
});
export type GmailThreadList = z.infer<typeof threadListSchema>;

const messageListSchema = z.object({
  messages: z
    .array(z.object({ id: z.string(), threadId: z.string() }))
    .optional()
    .default([]),
  nextPageToken: z.string().optional(),
  resultSizeEstimate: z.number().optional(),
});
export type GmailMessageList = z.infer<typeof messageListSchema>;

const messageRefSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).optional(),
});
const historyRecordSchema = z.object({
  id: z.string(),
  messages: z.array(messageRefSchema).optional(),
  messagesAdded: z.array(z.object({ message: messageRefSchema })).optional(),
  messagesDeleted: z.array(z.object({ message: messageRefSchema })).optional(),
  labelsAdded: z
    .array(z.object({ message: messageRefSchema, labelIds: z.array(z.string()).optional() }))
    .optional(),
  labelsRemoved: z
    .array(z.object({ message: messageRefSchema, labelIds: z.array(z.string()).optional() }))
    .optional(),
});
const historyListSchema = z.object({
  history: z.array(historyRecordSchema).optional().default([]),
  nextPageToken: z.string().optional(),
  historyId: z.string(),
});
export type GmailHistoryRecord = z.infer<typeof historyRecordSchema>;
export type GmailHistoryList = z.infer<typeof historyListSchema>;

// ---------------------------------------------------------------------------
// Errors

export type GmailErrorKind =
  /** The token was refused. The caller should check the Google account. */
  | "UNAUTHORIZED"
  /** Not allowed (not a rate limit): e.g. Gmail turned off for a Workspace user. */
  | "FORBIDDEN"
  /** Gone: a deleted thread, or a historyId too old for history.list (D12). */
  | "NOT_FOUND"
  /** Still rate limited after every retry, or Google asked to wait too long. */
  | "RATE_LIMITED"
  /** 5xx or network failure after every retry. */
  | "UNAVAILABLE"
  /** Any other 4xx: a bug in our request. */
  | "BAD_REQUEST"
  /** The answer didn't have the expected shape. */
  | "INVALID_RESPONSE";

export class GmailApiError extends Error {
  constructor(
    readonly kind: GmailErrorKind,
    readonly endpoint: string,
    readonly status?: number,
    /** For RATE_LIMITED: how long Google asked us to wait, when it said. */
    readonly retryAfterMs?: number,
    /**
     * Google's machine-readable reason for a 403, such as `accessNotConfigured` (the
     * Gmail API is off in the Cloud project). A short code, never message content.
     */
    readonly reason?: string,
  ) {
    const detail = [status ? `HTTP ${status}` : "", reason ?? ""].filter(Boolean).join(", ");
    super(`Gmail ${endpoint} failed: ${kind}${detail ? ` (${detail})` : ""}.`);
    this.name = "GmailApiError";
  }

  /** Whether trying the whole job again later may work. */
  get retryable(): boolean {
    return this.kind === "RATE_LIMITED" || this.kind === "UNAVAILABLE";
  }
}

// ---------------------------------------------------------------------------
// Client

export type GmailClientDeps = {
  fetch: typeof fetch;
  getAccessToken: (userId: string) => Promise<string>;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  log: Logger;
  /** Spends each request's quota units before it's sent. Default: shared per user. */
  pacer: QuotaPacer;
  /** Requests in flight at once. */
  maxConcurrent: number;
  /** Retries after the first attempt. */
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** When Gmail names a retry time (Retry-After, "Retry after <time>"), wait up to this long. */
  maxRetryAfterMs: number;
  timeoutMs: number;
  /** Counts each attempt for the admin area (usage.ts, D146). */
  countCall: (userId: string, units: number, ok: boolean) => void;
};

export const GMAIL_CLIENT_DEFAULTS = {
  maxConcurrent: 4,
  maxRetries: 5,
  baseDelayMs: 1_000,
  maxDelayMs: 32_000,
  maxRetryAfterMs: 10 * 60_000,
  timeoutMs: 30_000,
} as const;

function defaultDeps(userId: string): GmailClientDeps {
  return {
    pacer: quotaPacerFor(userId),
    fetch: globalThis.fetch,
    getAccessToken: (userId) => getGoogleAccessToken(userId),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random: Math.random,
    log: rootLog.child({ module: "gmail-client" }),
    countCall: (userId, units, ok) => countGmailCall(userId, units, ok),
    ...GMAIL_CLIENT_DEFAULTS,
  };
}

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

export type ListThreadsOptions = { q?: string; pageToken?: string; maxResults?: number };
export type ListMessagesOptions = ListThreadsOptions & { labelIds?: readonly string[] };
export type GetOptions = {
  format?: "full" | "metadata" | "minimal";
  /** With format "metadata": the headers to return. */
  metadataHeaders?: readonly string[];
};
export type ListHistoryOptions = {
  startHistoryId: string;
  pageToken?: string;
  maxResults?: number;
  historyTypes?: readonly ("messageAdded" | "messageDeleted" | "labelAdded" | "labelRemoved")[];
};

export type GmailClient = {
  getProfile(): Promise<GmailProfile>;
  listThreads(options?: ListThreadsOptions): Promise<GmailThreadList>;
  getThread(id: string, options?: GetOptions): Promise<GmailThread>;
  listMessages(options?: ListMessagesOptions): Promise<GmailMessageList>;
  getMessage(id: string, options?: GetOptions): Promise<GmailMessage>;
  listHistory(options: ListHistoryOptions): Promise<GmailHistoryList>;
};

/** A read-only Gmail client for one user. Create one per job; it limits its own concurrency. */
export function createGmailClient(
  userId: string,
  overrides: Partial<GmailClientDeps> = {},
): GmailClient {
  const deps = { ...defaultDeps(userId), ...overrides };
  const limit = createLimiter(deps.maxConcurrent);

  async function get<T>(
    endpoint: GmailEndpoint,
    path: string,
    query: Query,
    schema: z.ZodType<T>,
    units = quotaUnits(endpoint),
  ) {
    const url = new URL(`${GMAIL_API_BASE}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value as readonly string[]) url.searchParams.append(key, item);
      } else {
        url.searchParams.set(key, String(value));
      }
    }
    // Checked here, and the checked URL is the one sent.
    const checked = assertReadOnlyGmailRequest("GET", url);
    const body = await limit(() => send(endpoint, checked, units));
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new GmailApiError("INVALID_RESPONSE", endpoint);
    return parsed.data;
  }

  async function send(endpoint: GmailEndpoint, url: URL, units: number): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const outcome = await attemptOnce(endpoint, url, units);
      if (outcome.ok) return outcome.body;

      const { error } = outcome;
      if (!error.retryable || attempt >= deps.maxRetries) throw error;

      const backoff = Math.min(
        deps.maxDelayMs,
        deps.baseDelayMs * 2 ** attempt + Math.floor(deps.random() * deps.baseDelayMs),
      );
      const wait = Math.max(backoff, error.retryAfterMs ?? 0);
      // Our own backoff stops at maxDelayMs. A time Gmail named is honoured up to
      // maxRetryAfterMs; beyond that the job fails and the queue retries it later.
      const limit = error.retryAfterMs !== undefined ? deps.maxRetryAfterMs : deps.maxDelayMs;
      if (wait > limit) throw error;
      // A rate limit is about the whole user, not this request: slow everyone down.
      if (error.kind === "RATE_LIMITED") deps.pacer.pause(wait);
      deps.log.warn("gmail request retry", {
        userId,
        endpoint,
        kind: error.kind,
        status: error.status,
        reason: error.reason,
        attempt: attempt + 1,
        delayMs: wait,
      });
      await deps.sleep(wait);
    }
  }

  type Outcome = { ok: true; body: unknown } | { ok: false; error: GmailApiError };

  async function attemptOnce(endpoint: GmailEndpoint, url: URL, units: number): Promise<Outcome> {
    const outcome = await tryOnce(endpoint, url, units);
    deps.countCall(userId, units, outcome.ok);
    return outcome;
  }

  async function tryOnce(endpoint: GmailEndpoint, url: URL, units: number): Promise<Outcome> {
    // Every attempt costs quota, retries included.
    await deps.pacer.take(units);
    // Asked each attempt: a long backoff can outlast a token.
    const token = await deps.getAccessToken(userId);
    let response: Response;
    try {
      response = await deps.fetch(url, {
        method: "GET",
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
    } catch {
      // Network failure or timeout. The error text could include the URL; it isn't kept.
      return { ok: false, error: new GmailApiError("UNAVAILABLE", endpoint) };
    }

    if (response.ok) {
      try {
        return { ok: true, body: await response.json() };
      } catch {
        return {
          ok: false,
          error: new GmailApiError("INVALID_RESPONSE", endpoint, response.status),
        };
      }
    }
    return { ok: false, error: await toError(endpoint, response) };
  }

  return {
    getProfile: () => get("users.getProfile", "/profile", {}, profileSchema),
    listThreads: (options = {}) =>
      get(
        "threads.list",
        "/threads",
        { q: options.q, pageToken: options.pageToken, maxResults: options.maxResults },
        threadListSchema,
      ),
    getThread: (id, options = {}) =>
      get(
        "threads.get",
        `/threads/${encodeURIComponent(id)}`,
        { format: options.format, metadataHeaders: options.metadataHeaders },
        threadSchema,
        quotaUnits("threads.get", options.format),
      ),
    listMessages: (options = {}) =>
      get(
        "messages.list",
        "/messages",
        {
          q: options.q,
          pageToken: options.pageToken,
          maxResults: options.maxResults,
          labelIds: options.labelIds,
        },
        messageListSchema,
      ),
    getMessage: (id, options = {}) =>
      get(
        "messages.get",
        `/messages/${encodeURIComponent(id)}`,
        { format: options.format, metadataHeaders: options.metadataHeaders },
        messageSchema,
        quotaUnits("messages.get", options.format),
      ),
    listHistory: (options) =>
      get(
        "history.list",
        "/history",
        {
          startHistoryId: options.startHistoryId,
          pageToken: options.pageToken,
          maxResults: options.maxResults,
          historyTypes: options.historyTypes,
        },
        historyListSchema,
      ),
  };
}

/** Gmail answers rate limits with 429, or with 403 and one of these reasons. */
const RATE_LIMIT_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);

async function toError(endpoint: string, response: Response): Promise<GmailApiError> {
  const status = response.status;
  const headerWait = parseRetryAfter(response.headers.get("retry-after"));
  if (status >= 500) return new GmailApiError("UNAVAILABLE", endpoint, status, headerWait);
  if (status === 401) return new GmailApiError("UNAUTHORIZED", endpoint, status);
  if (status === 404) return new GmailApiError("NOT_FOUND", endpoint, status);
  if (status === 429 || status === 403) {
    // Only the reason code and a "Retry after" time are read; the body is never logged.
    const { reason, retryAt } = await errorDetails(response);
    const wait = maxDefined(headerWait, retryAt && Math.max(0, retryAt - Date.now()));
    if (status === 429 || RATE_LIMIT_REASONS.has(reason ?? "")) {
      return new GmailApiError("RATE_LIMITED", endpoint, status, wait, reason);
    }
    return new GmailApiError("FORBIDDEN", endpoint, status, undefined, reason);
  }
  return new GmailApiError("BAD_REQUEST", endpoint, status);
}

function maxDefined(...values: (number | undefined)[]): number | undefined {
  const defined = values.filter((v): v is number => typeof v === "number");
  return defined.length ? Math.max(...defined) : undefined;
}

/** A reason code looks like `accessNotConfigured` or `SERVICE_DISABLED`; anything else is dropped. */
const REASON_CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Gmail's rate-limit message: "User-rate limit exceeded.  Retry after 2026-12-10T02:50:00.000Z". */
const RETRY_AFTER_TIME = /Retry after (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/;

/** The error's reason code and, if the message names one, the time Gmail says to retry. */
async function errorDetails(
  response: Response,
): Promise<{ reason: string | undefined; retryAt: number | undefined }> {
  try {
    const body = (await response.json()) as {
      error?: {
        message?: unknown;
        errors?: { reason?: unknown }[];
        details?: { reason?: unknown; metadata?: { quota_unit?: unknown } }[];
      };
    };
    const candidates = [
      body.error?.errors?.[0]?.reason,
      ...(body.error?.details ?? []).map((detail) => detail?.reason),
    ];
    const reason = candidates.find(
      (r): r is string => typeof r === "string" && REASON_CODE.test(r),
    );
    const message = typeof body.error?.message === "string" ? body.error.message : "";
    const time = RETRY_AFTER_TIME.exec(message)?.[1];
    const named = time ? Date.parse(time) : NaN;
    // A per-minute quota ("1/min/{project}/{user}") resets within a minute: wait that out
    // rather than retrying into the same window.
    const perMinute = (body.error?.details ?? []).some(
      (detail) =>
        typeof detail?.metadata?.quota_unit === "string" &&
        detail.metadata.quota_unit.includes("/min/"),
    );
    const retryAt = !Number.isNaN(named) ? named : perMinute ? Date.now() + 60_000 : undefined;
    return { reason, retryAt };
  } catch {
    return { reason: undefined, retryAt: undefined };
  }
}

/** Retry-After in seconds or as an HTTP date, in milliseconds. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** Runs at most `max` tasks at once; the rest wait their turn in order. */
export function createLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) {
      // The finishing task hands its slot straight to us, so `active` is already counted.
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active++;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
