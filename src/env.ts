import { z } from "zod";

// Every environment variable the app and worker read, validated in one place.
// Error messages name the variable and the problem, never the value: some are secrets.

/** Treats an empty string as missing, so `KEY=` in a .env file fails like an absent key. */
function required<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (v === "" ? undefined : v), schema);
}

function text(hint?: string) {
  return z
    .string({
      error: (issue) => (issue.input === undefined ? "is missing" : "must be text"),
    })
    .refine((v) => v.trim().length > 0, { error: hint ?? "is missing" });
}

const isBase64Of32Bytes = (v: string) => {
  const bytes = Buffer.from(v, "base64");
  // Re-encoding catches stray characters, which Buffer.from silently drops.
  return bytes.length === 32 && bytes.toString("base64") === v;
};

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: required(
    text().refine((v) => /^postgres(ql)?:\/\//.test(v), {
      error: "must start with postgresql://",
    }),
  ),

  APP_URL: required(
    text().refine((v) => URL.canParse(v) && /^https?:$/.test(new URL(v).protocol), {
      error: "must be an http(s) URL, for example http://localhost:3000",
    }),
  ),

  AUTH_SECRET: required(
    text().refine((v) => v.length >= 32, {
      error: "must be at least 32 characters (run `pnpm gen:secrets`)",
    }),
  ),

  GOOGLE_CLIENT_ID: required(
    text().refine((v) => v.endsWith(".apps.googleusercontent.com"), {
      error: "must end with .apps.googleusercontent.com",
    }),
  ),
  GOOGLE_CLIENT_SECRET: required(text()),

  ENCRYPTION_KEY: required(
    text().refine(isBase64Of32Bytes, {
      error: "must be 32 random bytes in base64 (run `pnpm gen:secrets`)",
    }),
  ),
  ENCRYPTION_KEY_ID: required(
    text().refine((v) => /^[a-z0-9-]{1,32}$/.test(v), {
      error: "must be 1-32 lowercase letters, digits or dashes, for example k1",
    }),
  ),

  LLM_ALLOW_PRIVATE_HOSTS: z
    .preprocess(
      (v) => (v === "" || v === undefined ? "false" : v),
      z.enum(["true", "false"], { error: "must be true or false" }),
    )
    .transform((v) => v === "true"),

  /**
   * Google's cap on users of an unverified app (PRD 0006 req. 20). 0 after verification
   * hides the meter.
   */
  GOOGLE_USER_CAP: z
    .preprocess(
      (v) => (v === "" || v === undefined ? "100" : v),
      z.string().regex(/^\d+$/, { error: "must be a whole number, 0 or more" }),
    )
    .transform(Number),
  /** The OAuth app's publishing status in Google Cloud: test-mode grants expire every 7 days. */
  GOOGLE_OAUTH_STATUS: z.preprocess(
    (v) => (v === "" || v === undefined ? "testing" : v),
    z.enum(["testing", "production"], { error: "must be testing or production" }),
  ),
  /**
   * Key for the Google account hashes behind the cap (D131). Optional: without it, a key is
   * derived from ENCRYPTION_KEY, so rotating that key would start the count over.
   */
  GOOGLE_GRANT_SALT: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .refine((v) => v.length >= 32, {
        error: "must be at least 32 characters (run `pnpm gen:secrets`)",
      })
      .optional(),
  ),

  /**
   * Where "Assine agora" goes (PRD 0010 req. 19, D236). Optional. Read on the server and
   * passed down as a prop (D242), so a change needs a restart, not a rebuild.
   */
  NEXT_PUBLIC_UPGRADE_URL: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .refine((v) => URL.canParse(v) && new URL(v).protocol === "https:", {
        error: "must be an https URL, for example https://pinbox.app/assinar",
      })
      .optional(),
  ),
  /** The support contact: "Fale com o suporte" links and "Assine agora"'s fallback (D236). */
  NEXT_PUBLIC_SUPPORT_EMAIL: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.email({ error: "must be an e-mail address" }).optional(),
  ),

  LOG_LEVEL: z.preprocess(
    (v) => (v === "" || v === undefined ? "info" : v),
    z.enum(["debug", "info", "warn", "error"], {
      error: "must be one of debug, info, warn, error",
    }),
  ),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(
      `Invalid environment variables:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "Copy .env.example to .env.local and fill in the values.",
    );
    this.name = "EnvError";
  }
}

/** Validates a set of variables. Throws EnvError listing every problem at once. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`);
  throw new EnvError(problems);
}

/**
 * The contact variables that are empty (PRD 0010 req. 19), for the startup warning. Without
 * both, "Assine agora" is hidden; without the e-mail, "suporte" is plain text.
 */
export function missingContactVars(env: Env): string[] {
  return (["NEXT_PUBLIC_UPGRADE_URL", "NEXT_PUBLIC_SUPPORT_EMAIL"] as const).filter(
    (name) => env[name] === undefined,
  );
}

let cached: Env | undefined;

/** The validated environment of this process, parsed once on first use. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
