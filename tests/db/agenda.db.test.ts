import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory } from "@/generated/prisma/client";
import { hideEvent, unhideEvent } from "@/server/calendar/hide";
import { loadAgenda, loadIcsDownload } from "@/server/queries/agenda";
import { createTestDb, resetTestDb } from "./test-db";

// The Agenda query (PRD 0002 §4.8; task 8.4).

const db = createTestDb();
const TZ = "America/Sao_Paulo"; // UTC−3
const NOW = new Date("2026-12-10T15:00:00Z"); // Thu 12:00 in São Paulo
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

/** A thread with a note, for `owner`. */
async function threadWithNote(
  category: NoteCategory = "NEEDS_REPLY",
  owner = userId,
  llmCategory: NoteCategory = category,
) {
  const at = new Date("2026-12-01T12:00:00Z");
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: `Assunto ${seq}`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  const note = await db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory,
      category,
      title: `Nota ${seq}`,
      summary: "Resumo.",
      promptVersion: "classify-thread.v2",
      sortAt: at,
    },
  });
  return { thread, note };
}

async function event(
  start: string,
  options: {
    title?: string;
    end?: string;
    allDay?: boolean;
    hidden?: boolean;
    category?: NoteCategory;
    llmCategory?: NoteCategory;
    owner?: string;
  } = {},
) {
  const { thread, note } = await threadWithNote(
    options.category,
    options.owner,
    options.llmCategory,
  );
  const startDate = new Date(start);
  return db.calendarEvent.create({
    data: {
      userId: options.owner ?? userId,
      threadId: thread.id,
      noteId: note.id,
      title: options.title ?? `Evento ${seq}`,
      start: startDate,
      end: options.end ? new Date(options.end) : new Date(startDate.getTime() + 3_600_000),
      allDay: options.allDay ?? false,
      participants: ["Ana"],
      status: "CONFIRMED",
      reason: "Confirmado.",
      hidden: options.hidden ?? false,
    },
  });
}

const week = (monday: string) => ({ week: monday, view: "semana" as const, eventId: null });
const list = { week: "2026-12-07", view: "lista" as const, eventId: null };

describe("loadAgenda", () => {
  it("gives one week in the user's time zone, without hidden or others' events", async () => {
    // Sun 06/12 22:30 local = Mon 01:30 UTC: still last week.
    await event("2026-12-07T01:30:00Z", { title: "Domingo à noite" });
    const monday = await event("2026-12-07T11:00:00Z", { title: "Segunda" });
    // Sun 13/12 22:00 local = Mon 14/12 01:00 UTC: still this week.
    const sunday = await event("2026-12-14T01:00:00Z", { title: "Domingo" });
    await event("2026-12-09T13:00:00Z", { hidden: true });
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    await event("2026-12-09T13:00:00Z", { owner: other });

    const data = await loadAgenda(db, userId, week("2026-12-07"), TZ, NOW);
    expect(data.today).toBe("2026-12-10");
    expect(data.events.map((e) => e.id)).toEqual([monday.id, sunday.id]);
    expect(data.events[0]).toMatchObject({
      title: "Segunda",
      allDay: false,
      participants: ["Ana"],
      category: "NEEDS_REPLY",
      status: "CONFIRMED",
    });
  });

  it("colors an event by its note's category, or the AI's when a switch skipped it", async () => {
    await event("2026-12-09T13:00:00Z", { category: "DEADLINE" });
    await event("2026-12-09T14:00:00Z", { category: "SKIPPED", llmCategory: "GOOD_TO_KNOW" });
    const data = await loadAgenda(db, userId, week("2026-12-07"), TZ, NOW);
    expect(data.events.map((e) => e.category)).toEqual(["DEADLINE", "GOOD_TO_KNOW"]);
  });

  it("lists today to 60 days ahead (D33), all-day events by their date", async () => {
    await event("2026-12-09T13:00:00Z", { title: "Ontem" });
    const allDayToday = await event("2026-12-10T00:00:00Z", {
      allDay: true,
      end: "2026-12-10T00:00:00Z",
    });
    const earlierToday = await event("2026-12-10T12:00:00Z", { title: "Hoje cedo" });
    const inTwoMonths = await event("2027-02-08T13:00:00Z"); // day 60
    await event("2027-02-10T13:00:00Z"); // past the list

    const data = await loadAgenda(db, userId, list, TZ, NOW);
    expect(data.events.map((e) => e.id)).toEqual([allDayToday.id, earlierToday.id, inTwoMonths.id]);
  });

  it("selects the event in the URL, else the next one still ahead (req. 49)", async () => {
    await event("2026-12-10T12:00:00Z", { title: "Já passou hoje" });
    const next = await event("2026-12-10T18:00:00Z", { title: "Mais tarde" });
    const last = await event("2026-12-20T13:00:00Z");
    const hidden = await event("2026-12-11T13:00:00Z", { hidden: true });

    let data = await loadAgenda(db, userId, week("2026-12-07"), TZ, NOW);
    expect(data.selected?.id).toBe(next.id);
    expect(data.upcoming).toEqual({ count: 3, lastDay: "2026-12-20" });

    data = await loadAgenda(db, userId, { ...week("2026-12-14"), eventId: last.id }, TZ, NOW);
    expect(data.selected?.id).toBe(last.id);
    // Hidden or someone else's: falls back to the next one.
    data = await loadAgenda(db, userId, { ...week("2026-12-14"), eventId: hidden.id }, TZ, NOW);
    expect(data.selected?.id).toBe(next.id);
  });

  it("has nothing to select or count without events ahead", async () => {
    await event("2026-12-01T13:00:00Z");
    const data = await loadAgenda(db, userId, week("2026-12-07"), TZ, NOW);
    expect(data).toMatchObject({
      events: [],
      selected: null,
      upcoming: { count: 0, lastDay: null },
    });
  });
});

describe("loadIcsDownload (req. 50)", () => {
  const opts = { appUrl: "http://localhost:3000", now: NOW };

  it("gives the owner the file, named from the title, linking the conversation", async () => {
    const e = await event("2026-12-10T13:00:00Z", { title: "Entrevista: etapa final" });
    const file = await loadIcsDownload(db, userId, e.id, opts);
    expect(file?.name).toBe("pinbox-entrevista-etapa-final.ics");
    expect(file?.body).toContain(`UID:${e.id}@pinbox`);
    expect(file?.body).toContain("DTSTART;TZID=America/Sao_Paulo:20261210T100000");
    expect(file?.body.replace(/\r\n /g, "")).toContain(
      `http://localhost:3000/conversa/${e.threadId}`,
    );
  });

  it("gives nothing for someone else's, a hidden or an unknown event", async () => {
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    const theirs = await event("2026-12-10T13:00:00Z", { owner: other });
    const hidden = await event("2026-12-10T13:00:00Z", { hidden: true });
    expect(await loadIcsDownload(db, userId, theirs.id, opts)).toBeNull();
    expect(await loadIcsDownload(db, userId, hidden.id, opts)).toBeNull();
    expect(await loadIcsDownload(db, userId, "not-an-id", opts)).toBeNull();
  });
});

describe("Não é um compromisso (req. 51)", () => {
  it("hides the event with a NOT_AN_EVENT feedback event, and Desfazer undoes both", async () => {
    const e = await event("2026-12-10T18:00:00Z", { category: "DEADLINE" });
    const result = await hideEvent(db, userId, e.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((await db.calendarEvent.findUniqueOrThrow({ where: { id: e.id } })).hidden).toBe(true);
    expect(
      await db.feedbackEvent.findUniqueOrThrow({ where: { id: result.feedbackId } }),
    ).toMatchObject({
      kind: "NOT_AN_EVENT",
      category: "DEADLINE",
      calendarEventId: e.id,
      threadId: e.threadId,
    });
    expect((await loadAgenda(db, userId, week("2026-12-07"), TZ, NOW)).events).toEqual([]);
    // Twice: nothing more to hide.
    expect(await hideEvent(db, userId, e.id)).toEqual({ ok: false, reason: "not_found" });

    expect(await unhideEvent(db, userId, result.feedbackId)).toEqual({ ok: true });
    expect((await db.calendarEvent.findUniqueOrThrow({ where: { id: e.id } })).hidden).toBe(false);
    expect(await db.feedbackEvent.count()).toBe(0);
  });

  it("doesn't touch someone else's event or feedback", async () => {
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    const theirs = await event("2026-12-10T18:00:00Z", { owner: other });
    expect(await hideEvent(db, userId, theirs.id)).toEqual({ ok: false, reason: "not_found" });
    const hidden = await hideEvent(db, other, theirs.id);
    if (!hidden.ok) throw new Error("expected ok");
    expect(await unhideEvent(db, userId, hidden.feedbackId)).toEqual({ ok: false });
    expect((await db.calendarEvent.findUniqueOrThrow({ where: { id: theirs.id } })).hidden).toBe(
      true,
    );
  });
});
