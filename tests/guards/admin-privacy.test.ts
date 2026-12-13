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
  "../db",
  "../auth/session", // the signed-in user, for the staff check
  "../jobs/definitions", // job names
  "../gmail/client", // a type: GmailErrorKind
  "../gmail/quota", // Gmail's quota units, for the operations tile
  "../queries/stats", // ledgerGroups: category, status and character counts only
]);

describe("admin privacy guard (req. 29)", () => {
  it("finds the admin code", () => {
    expect(adminServer.length).toBeGreaterThan(10);
    expect(adminUi.length).toBeGreaterThan(10);
  });

  it("names no email field or email-derived model in the admin server code", () => {
    const pattern = new RegExp(`\\b(${FORBIDDEN.join("|")})\\b`, "g");
    const hits = adminServer.flatMap((file) =>
      [...code(file).matchAll(pattern)].map((m) => `${rel(file)}: ${m[1]}`),
    );
    expect(hits).toEqual([]);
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

    const tables = adminServer.flatMap((file) => {
      const source = code(file);
      // Names a query defines for itself (WITH x AS (…)) aren't tables.
      const ctes = new Set([...source.matchAll(/\b(\w+)\s+AS\s+\(/g)].map((m) => m[1]));
      return (
        [...source.matchAll(/\b(?:FROM|JOIN)\s+([a-z_.]+)/g)]
          .map((m) => m[1])
          .filter((name) => !ctes.has(name))
          // "extract(epoch FROM t.analyzed_at …)" names a column, not a table.
          .filter((name) => name === "pgboss.job" || !name.includes("."))
      );
    });
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((table) => !TABLES.has(table))).toEqual([]);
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
