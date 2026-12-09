// Structured logger for the web app and the worker. One JSON object per line.
//
// PRD §7: never log email bodies, OAuth tokens or API keys. Callers should not pass them,
// but this module assumes someone eventually will, and cleans every log entry:
//   1. Fields with secret-like names (token, secret, apiKey, authorization…) → [REDACTED].
//   2. Fields with email-content names (body, html, snippet, prompt…) → [REDACTED].
//   3. Every string is scrubbed of secret-shaped values (Bearer …, ya29.…, sk-…, JWTs,
//      ?access_token=…) and email addresses are masked (a***@empresa.com).
//   4. Very long strings are dropped: a long text under an innocent name may be a body.
//   5. Errors keep only name, message, stack, code and status (all scrubbed), never the
//      request/response objects HTTP clients attach to them.

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const REDACTED = "[REDACTED]";
const MAX_STRING = 1000;
const MAX_STACK = 4000;
const MAX_DEPTH = 6;

// Field names whose values are secrets. Matched case-insensitively, anywhere in the name.
const SECRET_KEY =
  /token|secret|passw(or)?d|api[-_]?key|authori[sz]ation|cookie|credential|private[-_]?key|session|signature|^code$|^key$/i;
// Usage counters that merely contain "token".
const ALLOWED_KEY =
  /^(input|output|max|total|prompt|completion)_?tokens?$|^tokens?_?(used|count)$/i;
// Field names whose values are (or may contain) email text or text derived from it.
const CONTENT_KEY =
  /^(body|bodies|html|text|plain|plaintext|snippet|content|contents|raw|payload|prompt|messages|completion|response_?body|request_?body|parts?)$/i;

// Secret-shaped values, wherever they appear in a string.
const SECRET_PATTERNS: [RegExp, string][] = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`],
  [/\bya29\.[A-Za-z0-9._-]+/g, REDACTED], // Google access token
  [/\b1\/\/[A-Za-z0-9._-]{10,}/g, REDACTED], // Google refresh token
  [/\bsk-(ant-)?[A-Za-z0-9_-]{10,}/g, REDACTED], // Anthropic / OpenAI keys
  [/\bAIza[A-Za-z0-9_-]{20,}/g, REDACTED], // Google API key
  [/\bGOCSPX-[A-Za-z0-9_-]+/g, REDACTED], // Google OAuth client secret
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, REDACTED], // JWT
  [
    /([?&#](?:access_token|refresh_token|id_token|token|code|key|api_key|apikey|client_secret)=)[^&#\s]+/gi,
    `$1${REDACTED}`,
  ],
  [/(:\/\/[^:/\s@]+:)[^@\s/]+@/g, `$1${REDACTED}@`], // password in a URL
];

const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** Removes secret-shaped values and masks email addresses in free text. */
export function scrubString(text: string): string {
  let clean = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    clean = clean.replace(pattern, replacement);
  }
  return clean.replace(EMAIL, "$1***@$2");
}

function cleanString(text: string, max = MAX_STRING): string {
  if (text.length > max) return `[omitted: ${text.length} characters]`;
  return scrubString(text);
}

function cleanError(error: Error, seen: WeakSet<object>, depth: number): LogFields {
  const extra = error as Error & { code?: unknown; status?: unknown; cause?: unknown };
  const out: LogFields = {
    name: error.name,
    message: cleanString(error.message),
  };
  // Stacks are code locations, so they're cut short rather than dropped: the top frames
  // are the useful ones. Scrubbed like any other text.
  if (error.stack) {
    const stack = scrubString(error.stack);
    out.stack = stack.length > MAX_STACK ? `${stack.slice(0, MAX_STACK)}\n…[truncated]` : stack;
  }
  if (typeof extra.code === "string" || typeof extra.code === "number") out.code = extra.code;
  if (typeof extra.status === "number") out.status = extra.status;
  if (extra.cause !== undefined) out.cause = cleanValue(extra.cause, seen, depth + 1);
  return out;
}

function cleanValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === "string") return cleanString(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") {
    return typeof value === "function" || typeof value === "symbol" ? undefined : value;
  }
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);

  if (value instanceof Error) return cleanError(value, seen, depth);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof URL) return cleanString(value.toString());
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return "[Binary]";
  if (Array.isArray(value)) return value.map((item) => cleanValue(item, seen, depth + 1));
  if (value instanceof Map) return cleanObject(Object.fromEntries(value), seen, depth);
  if (typeof Headers !== "undefined" && value instanceof Headers) {
    return cleanObject(Object.fromEntries(value.entries()), seen, depth);
  }
  return cleanObject(value as Record<string, unknown>, seen, depth);
}

function cleanObject(value: Record<string, unknown>, seen: WeakSet<object>, depth: number) {
  const out: LogFields = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    if ((SECRET_KEY.test(key) && !ALLOWED_KEY.test(key)) || CONTENT_KEY.test(key)) {
      out[key] = REDACTED;
    } else {
      const clean = cleanValue(item, seen, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
  }
  return out;
}

/** The redacted copy of `fields` that a log line will contain. Exported for tests. */
export function redact(fields: LogFields): LogFields {
  return cleanObject(fields, new WeakSet(), 0);
}

export type Logger = {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds `bindings` (e.g. { job: "sync", userId }) to every line. */
  child(bindings: LogFields): Logger;
};

export type LoggerOptions = {
  level?: LogLevel;
  /** Where lines go. Default: stdout, and stderr for errors. */
  sink?: (line: string, level: LogLevel) => void;
  bindings?: LogFields;
  now?: () => Date;
};

function defaultSink(line: string, level: LogLevel) {
  (level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
}

function levelFromEnv(): LogLevel {
  // Read directly, not through getEnv(): logging must work even when other env is invalid.
  const value = process.env.LOG_LEVEL;
  return value && value in LEVELS ? (value as LogLevel) : "info";
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? levelFromEnv();
  const sink = options.sink ?? defaultSink;
  const bindings = options.bindings ?? {};
  const now = options.now ?? (() => new Date());

  function write(lineLevel: LogLevel, msg: string, fields?: LogFields) {
    if (LEVELS[lineLevel] < LEVELS[level]) return;
    // Clean everything, including the message and the bindings: nothing raw is written.
    const entry = {
      time: now().toISOString(),
      level: lineLevel,
      msg: cleanString(msg),
      ...redact(bindings),
      ...(fields ? redact(fields) : {}),
    };
    sink(JSON.stringify(entry), lineLevel);
  }

  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (more) => createLogger({ level, sink, now, bindings: { ...bindings, ...more } }),
  };
}

/** The app's logger. Use `log.child({ job: "sync", userId })` for context. */
export const log: Logger = createLogger();
