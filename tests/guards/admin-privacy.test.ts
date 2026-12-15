// The admin area never reads what comes from a user's Gmail (PRD 0006 req. 29; Google's
// Limited Use policy). A static check over the admin code; tests/db/admin-privacy.db.test.ts
// checks the outputs with real data.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isTestFile, root, sourceFiles } from "./source-files";

const adminServer = sourceFiles(path.join(root, "src/server/admin")).filter((f) => !isTestFile(f));
const adminUi = [
  ...sourceFiles(path.join(root, "src/app/admin")),
  ...sourceFiles(path.join(root, "src/components/admin")),
].filter((f) => !isTestFile(f));

const rel = (file: string) => path.relative(root, file).replaceAll("\\", "/");

/** The code without comments, so a comment naming a field isn't a hit. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/**
 * Fields and models that hold email content, people from the mailbox or AI output: note
 * texts, subjects, senders and recipients, contacts, the Agenda, daily summaries, custom
 * boards, follow-up texts. Prisma and SQL spellings both.
 */
const FORBIDDEN = [
  "title",
  "summary",
  "task",
  "output",
  "subject",
  "snippet",
  "fromName",
  "from_name",
  "fromEmail",
  "from_email",
  "toAddresses",
  "to_addresses",
  "ccAddresses",
  "cc_addresses",
  "labelIds",
  "label_ids",
  "attachmentNames",
  "attachment_names",
  "gmailThreadId",
  "gmail_thread_id",
  "gmailMessageId",
  "gmail_message_id",
  "waitFor",
  "wait_for",
  "recipientName",
  "recipient_name",
  "recipientCompany",
  "recipient_company",
  "recipientEmail",
  "recipient_email",
  "company",
  "participants",
  "goal",
  "prompt",
  "messageMeta",
  "contact",
  "contacts",
  "threadContact",
  "thread_contacts",
  "calendarEvent",
  "calendar_events",
  "dailySummary",
  "daily_summaries",
  "customBoard",
  "custom_boards",
  "custom_board_pins",
  "boardSuggestion",
  "board_suggestions",
  "about",
];

/**
 * The one admin file that counts AI board suggestions (PRD 0008 req. 37, D209). To tell
 * whether an accepted board is still in use (D191) it may read board_suggestions,
 * custom_boards and custom_board_pins, by ids, status and timestamps. Suggestion and board
 * names, goals and reasons stay forbidden there, with the plain word "name" too.
 */
const SUGGESTIONS_FILE = "src/server/admin/suggestions.ts";
const SUGGESTIONS_TABLES = ["board_suggestions", "custom_boards", "custom_board_pins"];
const SUGGESTIONS_FORBIDDEN = [
  ...FORBIDDEN.filter((word) => !SUGGESTIONS_TABLES.includes(word)),
  "name",
];

/** Prisma models the admin server code may query. */
const MODELS = new Set([
  "user",
  "staffMember",
  "adminAccessLog",
  "googleAccount",
  "googleGrant",
  "llmConnection",
  "note",
  "feedbackEvent",
  "followUp",
  "userActivityDay",
  "funnelEvent",
  "gmailApiMinute",
  "session",
]);

/** Tables its raw SQL may read. Columns are kept in check by FORBIDDEN. */
const TABLES = new Set([
  "users",
  "staff_members",
  "admin_access_logs",
  "google_accounts",
  "google_grants",
  "llm_connections",
  "llm_calls",
  "notes",
  "threads",
  "messages", // the sync delay (D147): times and is_from_user only
  "feedback_events",
  "follow_ups",
  "time_saved_entries",
  "user_activity_days",
  "funnel_events",
  "gmail_api_minutes",
  "pgboss.job",
]);

/**
 * Server modules outside src/server/admin that admin code may import, each reviewed:
 * none returns email content.
 */
const SERVER_IMPORTS = new Set([
  "@/server/db",
  "@/server/log",
  "@/server/crypto/encryption", // the deletion's token revoke
  "@/server/jobs/queue", // resync and deletion
  "@/server/funnel/server-events", // the grant key, for the deletion
  "@/server/account/delete-account",
  "@/server/account/features", // PRD 0010: reads and writes user_features only (on/off flags)
  "../db",
  "../auth/session", // the signed-in user, for the staff check
  "../jobs/definitions", // job names
  "../gmail/client", // a type: GmailErrorKind
  "../gmail/quota", // Gmail's quota units, for the operations tile
  "../queries/stats", // ledgerGroups: category, status and character counts only
]);

/** Forbidden words in one admin server file's code. */
function forbiddenHits(file: string, source: string): string[] {
  const words = file === SUGGESTIONS_FILE ? SUGGESTIONS_FORBIDDEN : FORBIDDEN;
  const pattern = new RegExp(`\\b(${words.join("|")})\\b`, "g");
  return [...source.matchAll(pattern)].map((m) => `${file}: ${m[1]}`);
}

/** Tables one admin server file's raw SQL reads that it isn't allowed to. */
function tableHits(file: string, source: string): string[] {
  const allowed = new Set([...TABLES, ...(file === SUGGESTIONS_FILE ? SUGGESTIONS_TABLES : [])]);
  // Names a query defines for itself (WITH x AS (…)) aren't tables.
  const ctes = new Set([...source.matchAll(/\b(\w+)\s+AS\s+\(/g)].map((m) => m[1]));
  return (
    [...source.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)]
      .map((m) => m[1])
      .filter((name) => !ctes.has(name))
      // "extract(epoch FROM t.analyzed_at …)" names a column, not a table.
      .filter((name) => name === "pgboss.job" || !name.includes("."))
      .filter((name) => !allowed.has(name))
      .map((name) => `${file}: ${name}`)
  );
}

describe("admin privacy guard (req. 29)", () => {
  it("finds the admin code", () => {
    expect(adminServer.length).toBeGreaterThan(10);
    expect(adminUi.length).toBeGreaterThan(10);
  });

  it("names no email field or email-derived model in the admin server code", () => {
    expect(adminServer.flatMap((file) => forbiddenHits(rel(file), code(file)))).toEqual([]);
  });

  it("lets only the suggestions file read suggestion and board tables, never their texts (D209)", () => {
    const counts = `SELECT count(*) FROM board_suggestions bs JOIN custom_boards cb ON cb.id = bs.board_id
      JOIN custom_board_pins p ON p.board_id = cb.id WHERE bs.status = 'ACCEPTED'`;
    expect(forbiddenHits(SUGGESTIONS_FILE, counts)).toEqual([]);
    expect(tableHits(SUGGESTIONS_FILE, counts)).toEqual([]);
    // Any other admin file: the same query is refused.
    expect(tableHits("src/server/admin/value.ts", counts)).toHaveLength(3);
    expect(forbiddenHits("src/server/admin/value.ts", counts)).not.toEqual([]);
    // The texts stay forbidden in the suggestions file, in every spelling.
    for (const planted of [
      "SELECT bs.name FROM board_suggestions bs",
      "bs.goal",
      "s.about",
      "cb.name",
    ]) {
      expect(forbiddenHits(SUGGESTIONS_FILE, planted)).not.toEqual([]);
    }
  });

  it("queries only the allowed models and tables", () => {
    const models = adminServer.flatMap((file) =>
      [
        ...code(file).matchAll(
          /\.(\w+)\.(?:findMany|findUnique|findFirst|count|aggregate|groupBy|create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g,
        ),
      ].map((m) => m[1]),
    );
    expect(models.length).toBeGreaterThan(0);
    expect(models.filter((model) => !MODELS.has(model))).toEqual([]);

    expect(adminServer.some((file) => /\b(?:FROM|JOIN)\s+[a-z_]+/.test(code(file)))).toBe(true);
    expect(adminServer.flatMap((file) => tableHits(rel(file), code(file)))).toEqual([]);
  });

  it("imports only reviewed server modules", () => {
    const imports = [...adminServer, ...adminUi].flatMap((file) =>
      [...code(file).matchAll(/from\s+"([^"]+)"/g)].map((m) => ({ file, spec: m[1] })),
    );
    const outside = imports.filter(({ file, spec }) => {
      if (spec.startsWith("@/server/"))
        return !spec.startsWith("@/server/admin/") && !SERVER_IMPORTS.has(spec);
      if (!spec.startsWith("../")) return false;
      // Relative imports that leave src/server/admin (or reach into src/server from the UI).
      const target = path.resolve(path.dirname(file), spec);
      const fromServer = rel(target).startsWith("src/server/");
      return (
        fromServer && !rel(target).startsWith("src/server/admin/") && !SERVER_IMPORTS.has(spec)
      );
    });
    expect(outside.map(({ file, spec }) => `${rel(file)}: ${spec}`)).toEqual([]);
  });
});
