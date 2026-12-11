import { describe, expect, it } from "vitest";
import type { ExtractedEvent } from "../analysis/thread-analysis";
import {
  DEADLINE_REASON,
  deadlineEvent,
  placeEvent,
  placeEvents,
  threadEventDrafts,
  zonedToUtc,
} from "./events";

const SP = "America/Sao_Paulo"; // UTC−3, no DST since 2019

const event = (overrides: Partial<ExtractedEvent> = {}): ExtractedEvent => ({
  title: "Entrevista: etapa de system design",
  start: "2026-12-10T10:00",
  end: "2026-12-10T11:30",
  all_day: false,
  location: "Zoom (link no e-mail)",
  participants: ["Priya Natarajan"],
  status: "proposed",
  reason: "A Priya propôs o novo horário.",
  ...overrides,
});

describe("zonedToUtc", () => {
  it("converts local time with the zone's offset, DST included", () => {
    const local = { year: 2026, month: 12, day: 10, hour: 10, minute: 0 };
    expect(zonedToUtc(local, SP).toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(zonedToUtc(local, "Europe/Lisbon").toISOString()).toBe("2026-12-10T10:00:00.000Z");
    // New York: −5 in December, −4 in July.
    expect(zonedToUtc(local, "America/New_York").toISOString()).toBe("2026-12-10T15:00:00.000Z");
    expect(zonedToUtc({ ...local, month: 7 }, "America/New_York").toISOString()).toBe(
      "2026-07-10T14:00:00.000Z",
    );
  });
});

describe("placeEvent (PRD 0002 req. 41, D47)", () => {
  it("stores a timed event in UTC from the user's local time", () => {
    expect(placeEvent(event(), SP)).toEqual({
      title: "Entrevista: etapa de system design",
      start: new Date("2026-12-10T13:00:00Z"),
      end: new Date("2026-12-10T14:30:00Z"),
      allDay: false,
      location: "Zoom (link no e-mail)",
      participants: ["Priya Natarajan"],
      status: "PROPOSED",
      reason: "A Priya propôs o novo horário.",
    });
  });

  it("lasts one hour without an end, or with an end before the start", () => {
    expect(placeEvent(event({ end: null }), SP)?.end).toEqual(new Date("2026-12-10T14:00:00Z"));
    expect(placeEvent(event({ end: "2026-12-10T09:00" }), SP)?.end).toEqual(
      new Date("2026-12-10T14:00:00Z"),
    );
  });

  it("reads an end given as a time only, on the start's day", () => {
    expect(placeEvent(event({ end: "11:30" }), SP)?.end).toEqual(new Date("2026-12-10T14:30:00Z"));
  });

  it("accepts a time with an offset as given", () => {
    expect(placeEvent(event({ start: "2026-12-10T10:00:00-03:00", end: null }), SP)?.start).toEqual(
      new Date("2026-12-10T13:00:00Z"),
    );
  });

  it("keeps all-day dates at 00:00 UTC, also when the AI gave a time", () => {
    const allDay = placeEvent(event({ start: "2026-12-15", end: null, all_day: true }), SP);
    expect(allDay).toMatchObject({
      allDay: true,
      start: new Date("2026-12-15T00:00:00Z"),
      end: new Date("2026-12-15T00:00:00Z"),
    });
    // A date with all_day false is still all day; a time with all_day true keeps its local day.
    expect(placeEvent(event({ start: "2026-12-15", all_day: false, end: null }), SP)?.allDay).toBe(
      true,
    );
    expect(
      placeEvent(event({ start: "2026-12-15T23:30", all_day: true, end: null }), SP)?.start,
    ).toEqual(new Date("2026-12-15T00:00:00Z"));
    expect(
      placeEvent(event({ start: "2026-12-15", end: "2026-12-17", all_day: true }), SP)?.end,
    ).toEqual(new Date("2026-12-17T00:00:00Z"));
  });

  it("drops what it can't place, without failing the others", () => {
    expect(placeEvent(event({ start: "quinta de manhã" }), SP)).toBeNull();
    expect(placeEvent(event({ start: "2026-02-30T10:00" }), SP)).toBeNull();
    expect(placeEvent(event({ start: "2026-12-10T25:00" }), SP)).toBeNull();
    const drafts = placeEvents([event({ start: "semana que vem" }), event()], SP);
    expect(drafts).toHaveLength(1);
  });

  it("drops repeats of the same start and title", () => {
    expect(
      placeEvents([event(), event({ location: null }), event({ title: "Outra" })], SP),
    ).toHaveLength(2);
  });

  it("maps the statuses", () => {
    expect(placeEvent(event({ status: "confirmed" }), SP)?.status).toBe("CONFIRMED");
    expect(placeEvent(event({ status: "awaiting_reply" }), SP)?.status).toBe("AWAITING_REPLY");
  });
});

describe("deadline events (req. 42) and a thread's drafts (D48)", () => {
  const note = { title: "Inscrição do curso", dueDate: new Date("2026-12-14T00:00:00Z") };

  it("makes an all-day Prazo from the due date", () => {
    expect(deadlineEvent(note)).toEqual({
      title: "Inscrição do curso",
      start: note.dueDate,
      end: note.dueDate,
      allDay: true,
      location: null,
      participants: [],
      status: "DEADLINE",
      reason: DEADLINE_REASON,
    });
    expect(deadlineEvent({ ...note, dueDate: null })).toBeNull();
  });

  it("adds the deadline to the extracted events, and gives a skipped thread none", () => {
    const drafts = threadEventDrafts({ skipped: false, events: [event()], note, timeZone: SP });
    expect(drafts.map((d) => d.status)).toEqual(["PROPOSED", "DEADLINE"]);
    expect(threadEventDrafts({ skipped: true, events: [event()], note, timeZone: SP })).toEqual([]);
  });
});
