import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EnvError, envSchema, missingContactVars, parseEnv } from "./env";

const KEY = Buffer.alloc(32, 7).toString("base64");

const valid = {
  DATABASE_URL: "postgresql://pinbox:pinbox@localhost:5432/pinbox",
  APP_URL: "http://localhost:3000",
  AUTH_SECRET: "s".repeat(40),
  GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "GOCSPX-secret-value",
  ENCRYPTION_KEY: KEY,
  ENCRYPTION_KEY_ID: "k1",
};

function problemsFor(source: Record<string, string | undefined>): string[] {
  try {
    parseEnv(source);
  } catch (e) {
    expect(e).toBeInstanceOf(EnvError);
    return (e as EnvError).problems;
  }
  throw new Error("expected parseEnv to throw");
}

describe("parseEnv", () => {
  it("accepts a valid environment and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe("development");
    expect(env.LLM_ALLOW_PRIVATE_HOSTS).toBe(false);
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("parses LLM_ALLOW_PRIVATE_HOSTS as a boolean", () => {
    expect(parseEnv({ ...valid, LLM_ALLOW_PRIVATE_HOSTS: "true" }).LLM_ALLOW_PRIVATE_HOSTS).toBe(
      true,
    );
    expect(problemsFor({ ...valid, LLM_ALLOW_PRIVATE_HOSTS: "yes" })).toEqual([
      "LLM_ALLOW_PRIVATE_HOSTS must be true or false",
    ]);
  });

  it("reads the admin area's Google settings (PRD 0006), with defaults", () => {
    const env = parseEnv(valid);
    expect(env.GOOGLE_USER_CAP).toBe(100);
    expect(env.GOOGLE_OAUTH_STATUS).toBe("testing");
    expect(env.GOOGLE_GRANT_SALT).toBeUndefined();
    const set = parseEnv({
      ...valid,
      GOOGLE_USER_CAP: "0",
      GOOGLE_OAUTH_STATUS: "production",
      GOOGLE_GRANT_SALT: "g".repeat(32),
    });
    expect([set.GOOGLE_USER_CAP, set.GOOGLE_OAUTH_STATUS]).toEqual([0, "production"]);
    expect(
      problemsFor({
        ...valid,
        GOOGLE_USER_CAP: "-1",
        GOOGLE_OAUTH_STATUS: "verified",
        GOOGLE_GRANT_SALT: "short",
      }),
    ).toEqual([
      "GOOGLE_USER_CAP must be a whole number, 0 or more",
      "GOOGLE_OAUTH_STATUS must be testing or production",
      "GOOGLE_GRANT_SALT must be at least 32 characters (run `pnpm gen:secrets`)",
    ]);
  });

  it("reads the contact variables (PRD 0010 req. 19), both optional", () => {
    const env = parseEnv(valid);
    expect(env.NEXT_PUBLIC_UPGRADE_URL).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPPORT_EMAIL).toBeUndefined();
    expect(missingContactVars(env)).toEqual([
      "NEXT_PUBLIC_UPGRADE_URL",
      "NEXT_PUBLIC_SUPPORT_EMAIL",
    ]);
    const set = parseEnv({
      ...valid,
      NEXT_PUBLIC_UPGRADE_URL: "https://pinbox.example/assinar",
      NEXT_PUBLIC_SUPPORT_EMAIL: "suporte@pinbox.example",
    });
    expect(missingContactVars(set)).toEqual([]);
    expect(missingContactVars(parseEnv({ ...valid, NEXT_PUBLIC_UPGRADE_URL: "" }))).toHaveLength(2);
    expect(
      problemsFor({
        ...valid,
        NEXT_PUBLIC_UPGRADE_URL: "http://pinbox.example/assinar",
        NEXT_PUBLIC_SUPPORT_EMAIL: "suporte",
      }),
    ).toEqual([
      "NEXT_PUBLIC_UPGRADE_URL must be an https URL, for example https://pinbox.app/assinar",
      "NEXT_PUBLIC_SUPPORT_EMAIL must be an e-mail address",
    ]);
  });

  it("lists every missing variable at once", () => {
    const problems = problemsFor({});
    for (const name of Object.keys(valid)) {
      expect(problems).toContain(`${name} is missing`);
    }
  });

  it("treats an empty value as missing", () => {
    expect(problemsFor({ ...valid, GOOGLE_CLIENT_SECRET: "" })).toEqual([
      "GOOGLE_CLIENT_SECRET is missing",
    ]);
  });

  it.each([
    ["DATABASE_URL", "mysql://localhost/db", "must start with postgresql://"],
    ["APP_URL", "localhost:3000", "must be an http(s) URL"],
    ["AUTH_SECRET", "too-short", "at least 32 characters"],
    ["GOOGLE_CLIENT_ID", "123-abc", "must end with .apps.googleusercontent.com"],
    ["ENCRYPTION_KEY", Buffer.alloc(16).toString("base64"), "32 random bytes in base64"],
    ["ENCRYPTION_KEY", `${KEY.slice(0, -2)}!!`, "32 random bytes in base64"],
    ["ENCRYPTION_KEY_ID", "Key 1", "lowercase letters, digits or dashes"],
    ["LOG_LEVEL", "verbose", "must be one of debug, info, warn, error"],
  ])("rejects a bad %s", (name, value, message) => {
    const problems = problemsFor({ ...valid, [name]: value });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(name);
    expect(problems[0]).toContain(message);
  });

  it("never puts a value in the error message", () => {
    const secrets = {
      AUTH_SECRET: "short-secret-value",
      GOOGLE_CLIENT_SECRET: "x",
      ENCRYPTION_KEY: "not-base64-secret-key",
      DATABASE_URL: "mysql://admin:hunter2@db/x",
    };
    try {
      parseEnv({ ...valid, ...secrets, GOOGLE_CLIENT_ID: "leaky-client-id" });
    } catch (e) {
      const message = (e as Error).message;
      for (const value of [
        ...Object.values(secrets).filter((v) => v.length > 1),
        "leaky-client-id",
      ]) {
        expect(message).not.toContain(value);
      }
      expect(message).toContain(".env.example");
      return;
    }
    throw new Error("expected parseEnv to throw");
  });
});

describe(".env.example", () => {
  const file = readFileSync(path.resolve(import.meta.dirname, "../.env.example"), "utf8");
  const keys = file
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => line.slice(0, line.indexOf("=")));

  // `pnpm eval` reads its own variables (evals/classify-thread/run.ts); the app never does.
  const evalKeys = [
    "EVAL_PROVIDER",
    "EVAL_MODEL",
    "EVAL_API_KEY",
    "EVAL_BASE_URL",
    "EVAL_DEPLOYMENT",
  ];

  // `next dev` reads ALLOWED_DEV_ORIGINS in next.config.ts; the app never does.
  const devServerKeys = ["ALLOWED_DEV_ORIGINS"];

  it("lists exactly the variables the app reads (NODE_ENV aside)", () => {
    const schemaKeys = Object.keys(envSchema.shape).filter((k) => k !== "NODE_ENV");
    const appKeys = keys.filter((k) => !k.startsWith("EVAL_") && !devServerKeys.includes(k));
    expect([...appKeys].sort()).toEqual([...schemaKeys].sort());
  });

  it("lists the eval's variables, empty", () => {
    expect(keys.filter((k) => k.startsWith("EVAL_")).sort()).toEqual([...evalKeys].sort());
    for (const name of evalKeys) expect(file).toMatch(new RegExp(`^${name}=$`, "m"));
  });

  it("holds no secret values", () => {
    for (const name of [
      "AUTH_SECRET",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "ENCRYPTION_KEY",
      "GOOGLE_GRANT_SALT",
    ]) {
      expect(file).toMatch(new RegExp(`^${name}=$`, "m"));
    }
  });
});
