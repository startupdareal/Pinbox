import { describe, expect, it } from "vitest";
import { createLogger, redact, scrubString, type LogLevel } from "./log";

function capture(level: LogLevel = "debug") {
  const lines: { line: string; level: LogLevel }[] = [];
  const logger = createLogger({
    level,
    sink: (line, lineLevel) => lines.push({ line, level: lineLevel }),
    now: () => new Date("2026-12-09T12:00:00Z"),
  });
  const parsed = () => lines.map(({ line }) => JSON.parse(line) as Record<string, unknown>);
  const raw = () => lines.map(({ line }) => line).join("\n");
  return { logger, lines, parsed, raw };
}

// Realistic-looking fake secrets. None of these may ever appear in log output.
const secrets = {
  googleAccess: "ya29.a0AfB_byC1x2y3z4FAKEaccessTOKENvalue",
  googleRefresh: "1//0gFAKErefreshTOKENvalue-abcdefghij",
  anthropicKey: "sk-ant-api03-FAKEkeyVALUE1234567890",
  openaiKey: "sk-proj-FAKEopenaiKEY1234567890",
  geminiKey: "AIzaSyFAKEgeminiKEY12345678901234",
  clientSecret: "GOCSPX-FAKEclientSECRETvalue",
  jwt: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJlRkFLRQ",
  sessionToken: "3f9c2a7e-session-token-fake",
  encrypted: "k1:aXY=:dGFn:Y2lwaGVy",
  dbPassword: "hunter2-db-password",
  emailBody: "Oi Ana, segue o contrato confidencial com o valor de R$ 2.450.",
};

describe("logger output", () => {
  it("writes one JSON line with time, level and message", () => {
    const { logger, lines, parsed } = capture();
    logger.info("sync started", { userId: "u1", threads: 12 });

    expect(lines).toHaveLength(1);
    expect(lines[0].line).not.toContain("\n");
    expect(parsed()[0]).toEqual({
      time: "2026-12-09T12:00:00.000Z",
      level: "info",
      msg: "sync started",
      userId: "u1",
      threads: 12,
    });
  });

  it("drops lines below the level, and sends errors to the error sink level", () => {
    const { logger, lines } = capture("warn");
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    expect(lines.map((l) => l.level)).toEqual(["warn", "error"]);
  });

  it("adds child bindings to every line", () => {
    const { logger, parsed } = capture();
    const job = logger.child({ job: "first-sync", userId: "u1" });
    job.info("page fetched", { page: 2 });
    job.child({ threadId: "t9" }).warn("retrying");
    expect(parsed()).toMatchObject([
      { job: "first-sync", userId: "u1", page: 2 },
      { job: "first-sync", userId: "u1", threadId: "t9" },
    ]);
  });
});

describe("redaction by field name", () => {
  it.each([
    "accessToken",
    "refresh_token",
    "refreshTokenEnc",
    "id_token",
    "sessionToken",
    "apiKey",
    "api_key",
    "apiKeyEnc",
    "clientSecret",
    "client_secret",
    "password",
    "Authorization",
    "cookie",
    "set-cookie",
    "credentials",
    "privateKey",
    "code",
    "key",
  ])("redacts a secret named %s", (name) => {
    expect(redact({ [name]: "some-value" })).toEqual({ [name]: "[REDACTED]" });
  });

  it.each([
    "body",
    "html",
    "text",
    "snippet",
    "content",
    "raw",
    "payload",
    "prompt",
    "messages",
    "parts",
  ])("redacts email content named %s", (name) => {
    expect(redact({ [name]: "Oi Ana" })).toEqual({ [name]: "[REDACTED]" });
  });

  it("keeps harmless fields that only look similar", () => {
    const fields = {
      inputTokens: 1200,
      output_tokens: 300,
      maxTokens: 4096,
      messageCount: 5,
      message: "rate limited",
      textLength: 830,
      keyId: "k1",
      threadId: "18c2f0a",
    };
    // Token counters are usage numbers. "key" and "code" are redacted only as whole names,
    // so keyId (the encryption key's label, not the key) is kept.
    expect(redact(fields)).toEqual(fields);
  });

  it("redacts nested objects, arrays, Maps and Headers", () => {
    const headers = new Headers({
      Authorization: `Bearer ${secrets.googleAccess}`,
      Accept: "json",
    });
    expect(
      redact({
        request: { url: "https://gmail.googleapis.com/x", headers },
        accounts: [{ email: "x", refreshToken: secrets.googleRefresh }],
        map: new Map([["apiKey", secrets.anthropicKey]]),
      }),
    ).toEqual({
      request: {
        url: "https://gmail.googleapis.com/x",
        headers: { accept: "json", authorization: "[REDACTED]" },
      },
      accounts: [{ email: "x", refreshToken: "[REDACTED]" }],
      map: { apiKey: "[REDACTED]" },
    });
  });
});

describe("scrubbing values wherever they appear", () => {
  it.each([
    [`Authorization: Bearer ${secrets.googleAccess}`, "Authorization: Bearer [REDACTED]"],
    [`token ${secrets.googleAccess} expired`, "token [REDACTED] expired"],
    [`refresh with ${secrets.googleRefresh}`, "refresh with [REDACTED]"],
    [`key=${secrets.anthropicKey}`, "key=[REDACTED]"],
    [`bad key ${secrets.openaiKey}`, "bad key [REDACTED]"],
    [`gemini ${secrets.geminiKey}`, "gemini [REDACTED]"],
    [`secret ${secrets.clientSecret}`, "secret [REDACTED]"],
    [`jwt ${secrets.jwt}`, "jwt [REDACTED]"],
    [
      "https://oauth2.googleapis.com/x?access_token=abc123&alt=json",
      "https://oauth2.googleapis.com/x?access_token=[REDACTED]&alt=json",
    ],
    ["https://x.test/cb?code=4/0AXYZ&state=s", "https://x.test/cb?code=[REDACTED]&state=s"],
    [
      `postgresql://pinbox:${secrets.dbPassword}@localhost:5432/pinbox`,
      "postgresql://pinbox:[REDACTED]@localhost:5432/pinbox",
    ],
  ])("%s", (input, expected) => {
    expect(scrubString(input)).toBe(expected);
  });

  it("masks email addresses but keeps the domain", () => {
    expect(scrubString("from dana.reyes@northwind.com to ana@empresa.com.br")).toBe(
      "from d***@northwind.com to a***@empresa.com.br",
    );
  });

  it("scrubs the message itself, not only the fields", () => {
    const { logger, parsed } = capture();
    logger.error(`Google said invalid_grant for ${secrets.googleRefresh}`);
    expect(parsed()[0].msg).toBe("Google said invalid_grant for [REDACTED]");
  });

  it("drops very long strings, which could be an email body under an innocent name", () => {
    const { logger, parsed } = capture();
    logger.info("parsed", { extracted: "x".repeat(5000), subjectLength: 40 });
    expect(parsed()[0]).toMatchObject({
      extracted: "[omitted: 5000 characters]",
      subjectLength: 40,
    });
  });
});

describe("errors", () => {
  it("keeps name, message, stack, code and status, scrubbed", () => {
    const error = Object.assign(new Error(`401 for key ${secrets.anthropicKey}`), {
      status: 401,
      code: "AUTH",
    });
    const out = redact({ err: error }).err as Record<string, unknown>;
    expect(out).toMatchObject({
      name: "Error",
      message: "401 for key [REDACTED]",
      status: 401,
      code: "AUTH",
    });
    expect(String(out.stack)).not.toContain(secrets.anthropicKey);
  });

  it("never copies request/response objects attached by HTTP clients", () => {
    const error = Object.assign(new Error("Request failed"), {
      config: { headers: { Authorization: `Bearer ${secrets.googleAccess}` } },
      response: { data: { body: secrets.emailBody } },
    });
    const out = redact({ err: error }).err as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual(["message", "name", "stack"]);
  });

  it("cuts long stacks short instead of dropping them", () => {
    const error = new Error("deep");
    error.stack = `Error: deep\n${"    at frame (file.js:1:1)\n".repeat(300)}`;
    const stack = (redact({ err: error }).err as { stack: string }).stack;
    expect(stack.startsWith("Error: deep\n    at frame")).toBe(true);
    expect(stack.endsWith("…[truncated]")).toBe(true);
    expect(stack.length).toBeLessThan(4100);
  });

  it("follows the cause chain", () => {
    const error = new Error("sync failed", { cause: new Error(`token ${secrets.googleAccess}`) });
    const out = redact({ err: error }).err as { cause: { message: string } };
    expect(out.cause.message).toBe("token [REDACTED]");
  });
});

describe("robustness", () => {
  it("handles circular references, deep nesting, BigInt, dates and functions", () => {
    const loop: Record<string, unknown> = { name: "loop" };
    loop.self = loop;
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 10; i++) deep = { next: deep };

    const out = redact({
      loop,
      deep,
      historyId: 9_007_199_254_740_993n,
      at: new Date("2026-12-09T12:00:00Z"),
      fn: () => 1,
    });
    expect(out.loop).toEqual({ name: "loop", self: "[Circular]" });
    expect(JSON.stringify(out.deep)).toContain("[Truncated]");
    expect(out.historyId).toBe("9007199254740993");
    expect(out.at).toBe("2026-12-09T12:00:00.000Z");
    expect(out).not.toHaveProperty("fn");
  });
});

describe("nothing secret ever reaches the output", () => {
  it("logs a messy object full of secrets without leaking any", () => {
    const { logger, raw } = capture();
    const job = logger.child({ userId: "u1", accessToken: secrets.googleAccess });
    job.error(`refresh failed: ${secrets.googleRefresh}`, {
      llm: { provider: "ANTHROPIC", apiKey: secrets.anthropicKey, prompt: secrets.emailBody },
      gmail: {
        url: `https://gmail.googleapis.com/gmail/v1/users/me/threads?access_token=${secrets.googleAccess}`,
        payload: { parts: [{ body: { data: secrets.emailBody } }] },
      },
      note: `user pasted ${secrets.openaiKey} and ${secrets.geminiKey}`,
      session: { sessionToken: secrets.sessionToken },
      stored: { refreshTokenEnc: secrets.encrypted, apiKeyEnc: secrets.encrypted },
      db: `postgresql://pinbox:${secrets.dbPassword}@db:5432/pinbox`,
      oauth: { clientSecret: secrets.clientSecret, idToken: secrets.jwt },
      err: new Error(`Bearer ${secrets.googleAccess} rejected`),
    });

    const output = raw();
    for (const [name, value] of Object.entries(secrets)) {
      expect(output, `${name} leaked`).not.toContain(value);
    }
    expect(output).toContain("u1");
    expect(output).toContain("ANTHROPIC");
  });
});
