import { describe, expect, it } from "vitest";
import { buildSeed, SEED_USER_EMAIL } from "./seed-data";

const now = new Date("2026-12-09T18:30:00Z");
const seed = buildSeed(now);
const notes = seed.threads.flatMap((t) => (t.note ? [t.note] : []));
const board = notes.filter((n) => n.category !== "SKIPPED" && n.status === "OPEN");

describe("seed data", () => {
  it("has the design's board: 2 notes per category, plus the failed fallback note", () => {
    const count = (category: string) => board.filter((n) => n.category === category).length;
    expect(count("NEEDS_REPLY")).toBe(2);
    expect(count("NEEDS_ACTION")).toBe(2);
    expect(count("DEADLINE")).toBe(2);
    expect(count("GOOD_TO_KNOW")).toBe(3); // 2 + "Não foi possível resumir"
  });

  it("has skipped threads for every reason in the design's strip", () => {
    // The legacy "Não é importante" note says OTHER: the user's choice, not the AI's.
    const reasons = notes
      .filter((n) => n.category === "SKIPPED" && n.override === "NONE")
      .map((n) => n.skipReason);
    expect(new Set(reasons)).toEqual(
      new Set(["NEWSLETTER", "NOTIFICATION", "RECEIPT", "PROMOTION"]),
    );
  });

  it("covers the edge cases: done note, failed note, pending and not-needed threads", () => {
    expect(notes.some((n) => n.status === "DONE")).toBe(true);
    expect(seed.threads.some((t) => t.analysisState === "FAILED" && t.note?.output === null)).toBe(
      true,
    );
    expect(seed.threads.some((t) => t.analysisState === "PENDING" && !t.note)).toBe(true);
    expect(seed.threads.some((t) => t.analysisState === "NOT_NEEDED" && !t.note)).toBe(true);
  });

  it("respects the PRD's length limits (req. 18)", () => {
    for (const note of board) {
      expect(note.title.length, note.title).toBeLessThanOrEqual(60);
      expect(note.summary.length, note.title).toBeLessThanOrEqual(220);
      if (note.task) expect(note.task.length, note.title).toBeLessThanOrEqual(60);
    }
  });

  it("gives tasks only to Needs action, and due dates to every deadline", () => {
    for (const note of board) {
      if (note.task) expect(note.category).toBe("NEEDS_ACTION");
      if (note.category === "DEADLINE") expect(note.dueDate).not.toBeNull();
      if (note.actionKind) expect(note.category).toBe("NEEDS_ACTION");
    }
  });

  it("stores due dates as date-only values (midnight UTC)", () => {
    for (const note of notes.filter((n) => n.dueDate)) {
      expect(note.dueDate!.toISOString()).toMatch(/T00:00:00\.000Z$/);
    }
  });

  it("keeps one timeline line per message, oldest first", () => {
    for (const thread of seed.threads) {
      const output = thread.note?.output;
      if (!output) continue;
      expect(output.timeline).toHaveLength(thread.messages.length);
      const dates = output.timeline.map((line) => Date.parse(line.date));
      expect(dates).toEqual([...dates].sort((a, b) => a - b));
    }
  });

  it("uses unique Gmail ids and puts every message in the past", () => {
    const threadIds = seed.threads.map((t) => t.gmailThreadId);
    const messageIds = seed.threads.flatMap((t) => t.messages.map((m) => m.gmailMessageId));
    expect(new Set(threadIds).size).toBe(threadIds.length);
    expect(new Set(messageIds).size).toBe(messageIds.length);
    for (const m of seed.threads.flatMap((t) => t.messages)) {
      expect(m.sentAt.getTime()).toBeLessThanOrEqual(now.getTime());
    }
  });

  it("marks the user's own messages consistently", () => {
    for (const m of seed.threads.flatMap((t) => t.messages)) {
      expect(m.isFromUser).toBe(m.from.email === SEED_USER_EMAIL);
      expect(m.labelIds.includes("SENT")).toBe(m.isFromUser);
    }
  });

  it("leaves Needs reply notes waiting: the newest message isn't the user's", () => {
    for (const thread of seed.threads.filter((t) => t.note?.category === "NEEDS_REPLY")) {
      expect(thread.messages.at(-1)!.isFromUser).toBe(false);
    }
  });

  it("only uses example domains and the design's sample address", () => {
    const emails = seed.threads.flatMap((t) =>
      t.messages.flatMap((m) => [m.from.email, ...m.to.map((p) => p.email)]),
    );
    for (const email of emails) {
      expect(email).toMatch(/\.example$|@suaempresa\.com\.br$/);
    }
  });

  it("pins the lease thread to the custom board", () => {
    expect(seed.customBoard.pins).toHaveLength(1);
    expect(seed.customBoard.pins[0].score).toBeGreaterThanOrEqual(0.6);
  });

  it("has v2 rejections: reasons on every one, plus a legacy reasonless one (PRD 0002 §4.7)", () => {
    const rejected = notes.filter((n) => n.status === "REJECTED");
    expect(rejected.length).toBeGreaterThanOrEqual(3);
    for (const n of rejected) expect(n.rejectReasons.length).toBeGreaterThan(0);
    expect(new Set(rejected.flatMap((n) => n.rejectReasons))).toEqual(
      new Set(["WRONG_CATEGORY", "BAD_SUMMARY", "OUT_OF_PERIOD"]),
    );
    expect(notes.filter((n) => n.status !== "REJECTED" && n.rejectReasons.length)).toEqual([]);
    expect(notes.filter((n) => n.override === "NOT_IMPORTANT")).toHaveLength(1);
  });

  it("measures every analyzed conversation, except the failed one (PRD 0002 req. 28, 34)", () => {
    for (const thread of seed.threads.filter((t) => t.note)) {
      if (thread.analysisState === "FAILED") expect(thread.note!.threadChars).toBe(0);
      else expect(thread.note!.threadChars).toBeGreaterThan(0);
    }
  });

  it("spreads resolved notes over the last month, for Stats' charts", () => {
    const days = new Set(
      seed.threads
        .filter((t) => t.note && t.note.status !== "OPEN")
        .map((t) => Math.floor((now.getTime() - t.messages.at(-1)!.sentAt.getTime()) / 86_400_000)),
    );
    expect(days.size).toBeGreaterThanOrEqual(15);
    expect(Math.max(...days)).toBeLessThan(30);
  });

  it("has Agenda events: an overlap, an all-day one and one on a resolved note", () => {
    const events = notes.flatMap((n) => n.events.map((e) => ({ ...e, status: n.status })));
    for (const e of events) {
      expect(e.end.getTime()).toBeGreaterThanOrEqual(e.start.getTime());
      expect(e.title.length).toBeLessThanOrEqual(60);
      expect(e.reason.length).toBeLessThanOrEqual(120);
    }
    const timed = events.filter((e) => !e.allDay);
    const overlaps = timed.some((a) =>
      timed.some((b) => a !== b && a.start < b.end && b.start < a.end),
    );
    expect(overlaps).toBe(true);
    expect(events.some((e) => e.allDay)).toBe(true);
    expect(events.some((e) => e.status === "DONE")).toBe(true);
  });
});
