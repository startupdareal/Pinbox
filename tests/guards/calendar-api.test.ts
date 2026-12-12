import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { GOOGLE_SCOPES } from "@/server/auth/config";
import { appSourceFiles, isTestFile, root } from "./source-files";

// PRD 0002 §1 and §7: the Agenda lives only inside Pinbox. No code may call a Google
// Calendar API or ask for a Calendar scope; ".ics" download is the only bridge (req. 50).
// Like the Gmail guard, this reads every source file in src/ and worker/.

/** Calendar API hosts and paths: calendar.googleapis.com, www.googleapis.com/calendar/v3… */
const CALENDAR_API = /calendar\.googleapis\.com|googleapis\.com\/calendar\b|\/calendar\/v3\b/i;
/** OAuth scopes: auth/calendar, auth/calendar.readonly, auth/calendar.events and so on. */
const CALENDAR_SCOPE = /googleapis\.com\/auth\/calendar\b/i;
/** Google's client libraries for Calendar (googleapis bundles every Google API). */
const FORBIDDEN_PACKAGE =
  /^(googleapis|@googleapis\/calendar|google-calendar.*|node-google-calendar|@googleworkspace\/.+)$/;
/** Client-library style calls: calendar.events.insert(…), google.calendar("v3"). */
const CALENDAR_RECEIVER =
  /\bcalendar\s*\.\s*(events|calendars|calendarList|acl|freebusy|settings|colors|channels)\b/;

type Finding = { line: number; problem: string };

function scan(fileName: string, text: string, opts: { isTest: boolean }): Finding[] {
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
      ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
        parent.moduleSpecifier === node) ||
      (ts.isCallExpression(parent) &&
        (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(parent.expression) && parent.expression.text === "require")))
    );
  };

  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const value = node.text;
      if (isModuleSpecifier(node)) {
        if (FORBIDDEN_PACKAGE.test(value)) report(node, `imports ${value}`);
      } else if (!opts.isTest) {
        if (CALENDAR_API.test(value)) report(node, "Google Calendar API address");
        if (CALENDAR_SCOPE.test(value)) report(node, "Google Calendar OAuth scope");
      }
    }
    if (!opts.isTest && ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee)) {
        const receiver = callee.expression.getText(source);
        if (CALENDAR_RECEIVER.test(receiver)) {
          report(node, `Calendar client call ${callee.getText(source)}()`);
        }
        if (callee.name.text === "calendar" && /\bgoogle$/.test(receiver)) {
          report(node, "google.calendar() client");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}

describe("Pinbox never calls a Google Calendar API (PRD 0002 §7)", () => {
  const files = appSourceFiles();

  it("found the source files (sanity check)", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("no file uses a Calendar address, scope, client call or library", () => {
    const problems = files.flatMap((file) =>
      scan(file, readFileSync(file, "utf8"), { isTest: isTestFile(file) }).map(
        ({ line, problem }) => `${path.relative(root, file)}:${line} ${problem}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it("package.json does not depend on a Calendar client library", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<
      string,
      Record<string, string> | undefined
    >;
    const deps = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
      .flatMap((field) => Object.keys(pkg[field] ?? {}))
      .filter((name) => FORBIDDEN_PACKAGE.test(name));
    expect(deps).toEqual([]);
  });

  it("the sign-in asks for no Calendar scope (no new OAuth scopes in v2)", () => {
    expect(GOOGLE_SCOPES.filter((scope) => CALENDAR_SCOPE.test(scope))).toEqual([]);
    expect(GOOGLE_SCOPES).toHaveLength(4);
  });
});

describe("the Calendar scanner catches what it should (self-test)", () => {
  const problemsIn = (code: string, isTest = false) =>
    scan("sample.ts", code, { isTest }).map((finding) => finding.problem);

  it.each([
    [
      "the REST address",
      'fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events");',
    ],
    ["the API host", 'const base = "https://calendar.googleapis.com";'],
    ["a v3 path in a template", "post(`${base}/calendar/v3/calendars/${id}/events`);"],
    ["the full scope", 'scope: "https://www.googleapis.com/auth/calendar"'],
    ["the read-only scope", 'scope: "https://www.googleapis.com/auth/calendar.readonly"'],
    ["the events scope", "`openid https://www.googleapis.com/auth/calendar.events`"],
    ["the googleapis import", 'import { google } from "googleapis";'],
    ["the @googleapis/calendar import", 'import { calendar } from "@googleapis/calendar";'],
    ["a require", 'const { google } = require("googleapis");'],
    ["a dynamic import", 'await import("@googleapis/calendar");'],
    ["a client-library insert", "await calendar.events.insert({ calendarId, requestBody });"],
    ["a client-library list", "cal.calendar.calendarList.list();"],
    ["google.calendar()", 'const calendar = google.calendar("v3");'],
  ])("flags %s", (_label, code) => {
    expect(problemsIn(code)).not.toEqual([]);
  });

  it.each([
    ["the Agenda route", 'redirect("/agenda"); const href = `/agenda/${id}/ics`;'],
    ["the .ics content type", 'headers: { "content-type": "text/calendar; charset=utf-8" }'],
    ["iCalendar text", 'lines.push("BEGIN:VCALENDAR", "PRODID:-//Pinbox//Agenda//PT");'],
    ["a local name", "const calendarEvent = await db.calendarEvent.findMany({ where });"],
    ["the word in copy", 'const label = "Nada é criado no seu Google Calendar.";'],
    ["the Gmail read-only scope", 'scope: "https://www.googleapis.com/auth/gmail.readonly"'],
  ])("allows %s", (_label, code) => {
    expect(problemsIn(code)).toEqual([]);
  });

  it("lets tests name Calendar addresses (as fixtures) but not import a client", () => {
    expect(problemsIn('const url = "https://calendar.googleapis.com";', true)).toEqual([]);
    expect(problemsIn('import { google } from "googleapis";', true)).not.toEqual([]);
  });
});
