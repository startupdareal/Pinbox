import { describe, expect, it } from "vitest";
import { dayToDate, ledgerUpdate, newMessages } from "./time-entries";

// PRD 0004 req. 2, D71–D74.

const SP = "America/Sao_Paulo";
const msg = (iso: string, fullChars: number) => ({ sentAt: new Date(iso), fullChars });

const thread = [
  msg("2026-12-09T13:00:00Z", 1200),
  msg("2026-12-10T15:00:00Z", 800),
  msg("2026-12-11T12:00:00Z", 500),
];

describe("newMessages (D72)", () => {
  it("returns every message when nothing was covered yet", () => {
    expect(newMessages(thread, null)).toEqual(thread);
  });

  it("returns only the messages sent after the marker", () => {
    expect(newMessages(thread, new Date("2026-12-10T15:00:00Z"))).toEqual([thread[2]]);
  });

  it("treats a message sent exactly at the marker as covered", () => {
    expect(newMessages(thread, thread[2].sentAt)).toEqual([]);
  });
});

describe("ledgerUpdate", () => {
  it("first analysis: one entry for the whole thread, dated by its newest message", () => {
    expect(
      ledgerUpdate({
        messages: thread,
        coveredUntil: null,
        cardChars: 150,
        timeZone: SP,
        failed: false,
      }),
    ).toEqual({
      entry: { day: "2026-12-11", newChars: 2500, cardChars: 150, noTimeData: false },
      coveredUntil: thread[2].sentAt,
      replaceNoTimeData: true,
    });
  });

  it("a new message: the entry counts only it, and the marker moves to it", () => {
    const update = ledgerUpdate({
      messages: thread,
      coveredUntil: thread[1].sentAt,
      cardChars: 170,
      timeZone: SP,
      failed: false,
    });
    expect(update.entry).toEqual({
      day: "2026-12-11",
      newChars: 500,
      cardChars: 170,
      noTimeData: false,
    });
    expect(update.coveredUntil).toEqual(thread[2].sentAt);
  });

  it("nothing new (a label change, say): no entry and the marker stays", () => {
    const update = ledgerUpdate({
      messages: thread,
      coveredUntil: thread[2].sentAt,
      cardChars: 170,
      timeZone: SP,
      failed: false,
    });
    expect(update).toEqual({
      entry: null,
      coveredUntil: thread[2].sentAt,
      replaceNoTimeData: false,
    });
  });

  it("a failed analysis: a 'no time data' entry with 0 characters, marker unchanged (D74)", () => {
    expect(
      ledgerUpdate({
        messages: thread,
        coveredUntil: thread[0].sentAt,
        cardChars: 40,
        timeZone: SP,
        failed: true,
      }),
    ).toEqual({
      entry: { day: "2026-12-11", newChars: 0, cardChars: 40, noTimeData: true },
      coveredUntil: thread[0].sentAt,
      replaceNoTimeData: true,
    });
  });

  it("a success after a failure counts every message after the marker, once", () => {
    const failed = ledgerUpdate({
      messages: thread,
      coveredUntil: null,
      cardChars: 40,
      timeZone: SP,
      failed: true,
    });
    const fixed = ledgerUpdate({
      messages: thread,
      coveredUntil: failed.coveredUntil,
      cardChars: 150,
      timeZone: SP,
      failed: false,
    });
    expect(fixed.entry?.newChars).toBe(2500);
    expect(fixed.replaceNoTimeData).toBe(true);
  });

  it("dates the entry in the user's time zone, not UTC (D73)", () => {
    // 01:30 UTC on the 12th is still the 11th in São Paulo (UTC−3), and the 12th in Lisbon.
    const late = [msg("2026-12-12T01:30:00Z", 300)];
    const base = { messages: late, coveredUntil: null, cardChars: 100, failed: false };
    expect(ledgerUpdate({ ...base, timeZone: SP }).entry?.day).toBe("2026-12-11");
    expect(ledgerUpdate({ ...base, timeZone: "Europe/Lisbon" }).entry?.day).toBe("2026-12-12");
  });

  it("finds the newest message even when Gmail lists them out of order", () => {
    const shuffled = [thread[2], thread[0], thread[1]];
    const update = ledgerUpdate({
      messages: shuffled,
      coveredUntil: null,
      cardChars: 100,
      timeZone: SP,
      failed: false,
    });
    expect(update.coveredUntil).toEqual(thread[2].sentAt);
    expect(update.entry?.day).toBe("2026-12-11");
  });

  it("an empty thread writes nothing", () => {
    expect(
      ledgerUpdate({ messages: [], coveredUntil: null, cardChars: 0, timeZone: SP, failed: false })
        .entry,
    ).toBeNull();
  });
});

describe("dayToDate", () => {
  it("gives midnight UTC, as a @db.Date column stores it", () => {
    expect(dayToDate("2026-12-11").toISOString()).toBe("2026-12-11T00:00:00.000Z");
  });
});
