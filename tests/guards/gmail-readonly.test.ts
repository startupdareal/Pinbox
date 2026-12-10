import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  assertReadOnlyGmailRequest,
  GMAIL_API_BASE,
  GmailWriteBlockedError,
} from "@/server/gmail/guard";

// PRD req. 8: Pinbox never sends, changes, moves, labels or deletes email.
// This test reads every source file in src/ and worker/ and fails if any of them
// could call a Gmail write endpoint. It also checks the runtime guard that every
// Gmail request passes through.

const root = path.resolve(import.meta.dirname, "../..");
const scanned = ["src", "worker"];
const skipped = new Set([path.join(root, "src", "generated")]);
const guardFile = path.join(root, "src", "server", "gmail", "guard.ts");

/** Gmail write endpoints, as path segments (users.messages.send → /send, and so on). */
const WRITE_SEGMENT =
  /\/(send|modify|batchModify|trash|untrash|delete|batchDelete|import|insert|labels|drafts|settings)(?=$|[/?:#])/;
/** Client-library style calls such as gmail.users.messages.modify(…). */
const WRITE_CALL =
  /^(send|modify|batchModify|trash|untrash|delete|batchDelete|import|insert|create|update|patch)$/;
/** The receiver of such a call: users.messages, users.settings.filters and so on. */
const GMAIL_RECEIVER = /\busers\s*\.\s*(messages|threads|drafts|labels|settings|history)\b/;
/** Google's Gmail client libraries. Pinbox calls the REST API through its own GET-only client. */
const FORBIDDEN_PACKAGE = /^(googleapis|@googleapis\/.+)$/;
/** OAuth scopes beyond read-only. Only gmail.readonly is allowed (PRD req. 2). */
// `https://mail.google.com/` is the full-access scope. Gmail's web pages live under
// `https://mail.google.com/mail/` (the "open in Gmail" link, PRD req. 34): only that
// path is allowed.
const WRITE_SCOPE =
  /googleapis\.com\/auth\/gmail\.(modify|send|compose|insert|labels|settings\.\w+|metadata)|mail\.google\.com(?!\/mail\/)/;
const GMAIL_HOST = /gmail\.googleapis\.com/;

function sourceFiles(dir: string): string[] {
  if (skipped.has(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

function isTestFile(file: string): boolean {
  return /\.test\.tsx?$/.test(file);
}

type Finding = { line: number; problem: string };

/** Checks one file's source text. Exported shape kept small so the scanner can test itself. */
function scan(fileName: string, text: string, opts: { isTest: boolean; isGuard: boolean }) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const findings: Finding[] = [];
  const report = (node: ts.Node, problem: string) =>
    findings.push({
      line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      problem,
    });

  const isModuleSpecifier = (node: ts.Node) => {
    const parent = node.parent;
    return (
      (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
      parent.moduleSpecifier === node
    );
  };
  const isImportCall = (node: ts.Node) =>
    ts.isCallExpression(node.parent) &&
    (node.parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.parent.expression) && node.parent.expression.text === "require"));

  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const value = node.text;
      if (isModuleSpecifier(node) || isImportCall(node)) {
        if (FORBIDDEN_PACKAGE.test(value)) report(node, `imports ${value}`);
      } else if (!opts.isTest) {
        const segment = WRITE_SEGMENT.exec(value);
        if (segment) report(node, `Gmail write path "/${segment[1]}"`);
        if (WRITE_SCOPE.test(value)) report(node, "OAuth scope beyond gmail.readonly");
        if (GMAIL_HOST.test(value) && !opts.isGuard) {
          report(node, "Gmail API address outside src/server/gmail/guard.ts");
        }
      }
    }
    if (
      !opts.isTest &&
      ts.isPropertyAccessExpression(node) &&
      WRITE_CALL.test(node.name.text) &&
      GMAIL_RECEIVER.test(node.expression.getText(source)) &&
      ts.isCallExpression(node.parent) &&
      node.parent.expression === node
    ) {
      report(node, `Gmail write call ${node.getText(source)}()`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}

describe("Gmail is read-only in the source (PRD req. 8)", () => {
  const files = scanned.flatMap((dir) => sourceFiles(path.join(root, dir)));

  it("found the source files (sanity check)", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files).toContain(guardFile);
  });

  it("no file uses a Gmail write path, write call, write scope or Google's Gmail library", () => {
    const problems = files.flatMap((file) =>
      scan(file, readFileSync(file, "utf8"), {
        isTest: isTestFile(file),
        isGuard: file === guardFile,
      }).map(({ line, problem }) => `${path.relative(root, file)}:${line} ${problem}`),
    );
    expect(problems).toEqual([]);
  });

  it("package.json does not depend on Google's Gmail client libraries", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<
      string,
      Record<string, string> | undefined
    >;
    const deps = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
      .flatMap((field) => Object.keys(pkg[field] ?? {}))
      .filter((name) => FORBIDDEN_PACKAGE.test(name));
    expect(deps).toEqual([]);
  });
});

describe("the scanner catches what it should (self-test)", () => {
  const app = { isTest: false, isGuard: false };
  const problemsIn = (code: string, opts = app) =>
    scan("sample.ts", code, opts).map((finding) => finding.problem);

  it.each([
    ["a send path", 'fetch(base + "/messages/send", { method: "POST" });'],
    ["a modify path in a template", "fetch(`${base}/messages/${id}/modify`);"],
    ["a trash path", 'const url = "/users/me/threads/abc/trash";'],
    ["a batchDelete path", 'post("/messages/batchDelete");'],
    ["a labels path", 'get("/users/me/labels");'],
    ["a drafts path", "get(`/drafts?x=1`);"],
    ["a settings path", 'get("/settings/filters");'],
    ["a client-library write call", "gmail.users.messages.modify({ id });"],
    ["a client-library send", "await gmail.users.drafts.send({ requestBody });"],
    ["a nested client-library call", "gmail.users.settings.filters.create({ requestBody });"],
    ["the googleapis import", 'import { google } from "googleapis";'],
    ["the @googleapis/gmail import", 'import { gmail } from "@googleapis/gmail";'],
    ["a require of googleapis", 'const { google } = require("googleapis");'],
    ["a dynamic import", 'await import("@googleapis/gmail");'],
    ["the modify scope", 'scope: "https://www.googleapis.com/auth/gmail.modify"'],
    ["full mailbox access", 'scope: "https://mail.google.com/"'],
    ["full mailbox access, without the slash", 'scope: "https://mail.google.com"'],
    [
      "the Gmail host outside the guard",
      'fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile");',
    ],
  ])("flags %s", (_label, code) => {
    expect(problemsIn(code)).not.toEqual([]);
  });

  it.each([
    ["the read-only scope", 'scope: "https://www.googleapis.com/auth/gmail.readonly"'],
    ["a module path that ends in a write word", 'import { x } from "@/server/account/delete";'],
    ["read endpoints", 'get("/messages"); get(`/threads/${id}`); get("/history");'],
    ["words without a slash", 'const label = "Excluir"; const kind = "settings";'],
    ["a non-Gmail send", "socket.send(data); queue.send(job);"],
    ["the Anthropic SDK", "await client.messages.create({ model, messages });"],
    ["app routes", 'redirect("/configuracoes"); redirect("/notas");'],
    ["a link to a thread in Gmail's web app", "`https://mail.google.com/mail/u/0/#all/${id}`"],
  ])("allows %s", (_label, code) => {
    expect(problemsIn(code)).toEqual([]);
  });

  it("lets tests name write paths (to prove they're refused) but not import the library", () => {
    const test = { isTest: true, isGuard: false };
    expect(problemsIn('expect(() => get("/messages/x/modify")).toThrow();', test)).toEqual([]);
    expect(problemsIn('import { google } from "googleapis";', test)).not.toEqual([]);
  });

  it("allows the Gmail host only in the guard file", () => {
    const code = 'const base = "https://gmail.googleapis.com/gmail/v1/users/me";';
    expect(problemsIn(code, { isTest: false, isGuard: true })).toEqual([]);
  });
});

describe("assertReadOnlyGmailRequest (runtime guard)", () => {
  it.each([
    "/profile",
    "/threads",
    "/threads/18c2f0a1b2",
    "/messages",
    "/messages/18C2F0A1B2C3D4E5",
    "/history",
  ])("allows GET %s", (endpoint) => {
    const url = `${GMAIL_API_BASE}${endpoint}?maxResults=10`;
    expect(assertReadOnlyGmailRequest("GET", url).href).toBe(url);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "HEAD", "get"])("refuses method %s", (method) => {
    expect(() => assertReadOnlyGmailRequest(method, `${GMAIL_API_BASE}/messages`)).toThrow(
      GmailWriteBlockedError,
    );
  });

  it.each([
    "/messages/send",
    "/messages/abc/modify",
    "/messages/batchModify",
    "/messages/abc/trash",
    "/threads/abc/untrash",
    "/messages/batchDelete",
    "/messages/import",
    "/labels",
    "/drafts",
    "/drafts/send",
    "/settings/filters",
    "/watch",
    "/messages/abc/attachments/def",
    "/messages/not-hex",
    "/threads/abc%2Fmodify",
    "/threads/../messages/abc/trash",
    "",
    "/",
  ])("refuses GET %s", (endpoint) => {
    expect(() => assertReadOnlyGmailRequest("GET", `${GMAIL_API_BASE}${endpoint}`)).toThrow(
      GmailWriteBlockedError,
    );
  });

  it.each([
    "https://gmail.googleapis.com/gmail/v1/users/other@example.com/messages",
    "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages",
    "https://evil.example/gmail/v1/users/me/messages",
    "http://gmail.googleapis.com/gmail/v1/users/me/messages",
    "https://user:pass@gmail.googleapis.com/gmail/v1/users/me/messages",
    "not a url",
  ])("refuses %s", (url) => {
    expect(() => assertReadOnlyGmailRequest("GET", url)).toThrow(GmailWriteBlockedError);
  });
});
