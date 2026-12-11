import { describe, expect, it } from "vitest";
import {
  agendaUrl,
  detailWhen,
  namesLabel,
  upcomingText,
  eventAriaLabel,
  eventOnDay,
  hourRange,
  listGroups,
  listWhen,
  parseAgendaParams,
  placeDay,
  timeRange,
  weekDays,
  weekHeading,
  whenLabel,
  type AgendaEvent,
} from "./agenda";

const TZ = "America/Sao_Paulo"; // UTC−3
const TODAY = "2026-12-10"; // Thursday
const ID = "0190a3c4-1111-7222-8333-944445555666";

let seq = 0;
function ev(start: string, end: string, overrides: Partial<AgendaEvent> = {}): AgendaEvent {
  seq += 1;
  return {
    id: `e${String(seq).padStart(3, "0")}`,
    title: `Evento ${seq}`,
    start,
    end,
    allDay: false,
    location: null,
    participants: [],
    status: "CONFIRMED",
    reason: "x",
    category: "NEEDS_REPLY",
    threadId: "t",
    subject: "s",
    ...overrides,
  };
}
/** Local São Paulo time "2026-12-10 10:00" → ISO. */
const sp = (local: string) => new Date(`${local.replace(" ", "T")}:00-03:00`).toISOString();

describe("URL state (D52)", () => {
  it("reads the week, view and event, and snaps the week to Monday", () => {
    expect(parseAgendaParams({}, TODAY)).toEqual({
      week: "2026-12-07",
      view: "semana",
      eventId: null,
    });
    expect(parseAgendaParams({ semana: "2026-12-16", vista: "lista", evento: ID }, TODAY)).toEqual({
      week: "2026-12-14",
      view: "lista",
      eventId: ID,
    });
    expect(parseAgendaParams({ semana: "2026-02-30", evento: "x" }, TODAY)).toEqual({
      week: "2026-12-07",
      view: "semana",
      eventId: null,
    });
  });

  it("leaves the defaults out of the URL", () => {
    expect(agendaUrl({ week: "2026-12-07", view: "semana", eventId: null }, TODAY)).toBe("/agenda");
    expect(agendaUrl({ week: "2026-12-14", view: "lista", eventId: ID }, TODAY)).toBe(
      `/agenda?semana=2026-12-14&vista=lista&evento=${ID}`,
    );
  });
});

describe("weeks and labels", () => {
  it("lists Monday to Sunday and names the week in pt-BR", () => {
    expect(weekDays("2026-12-07")).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(weekHeading("2026-12-07")).toBe("7 – 13 de dezembro de 2026");
    expect(weekHeading("2026-11-30")).toBe("30 de novembro – 6 de dezembro de 2026");
    expect(weekHeading("2026-12-28")).toBe("28 de dezembro de 2026 – 3 de janeiro de 2027");
  });

  it("writes times in the user's zone", () => {
    const e = ev(sp("2026-12-10 10:00"), sp("2026-12-10 11:30"), { title: "Entrevista" });
    expect(timeRange(e, TZ)).toBe("10:00–11:30");
    expect(listWhen(e, TZ)).toBe("Qui 10/12 · 10:00");
    expect(whenLabel(e, TZ)).toBe("Qui 10/12, 10:00–11:30");
    expect(eventAriaLabel(e, TZ)).toBe("Entrevista, Qui 10/12, 10:00–11:30");
    const allDay = ev("2026-12-14T00:00:00.000Z", "2026-12-15T00:00:00.000Z", { allDay: true });
    expect(timeRange(allDay, TZ)).toBe("Dia todo");
    expect(listWhen(allDay, TZ)).toBe("Seg 14/12");
    expect(whenLabel(allDay, TZ)).toBe("Seg 14/12 a Ter 15/12, dia todo");
  });

  it("places all-day events by their dates and timed ones by local days", () => {
    const allDay = ev("2026-12-14T00:00:00.000Z", "2026-12-14T00:00:00.000Z", { allDay: true });
    expect(eventOnDay(allDay, "2026-12-14", TZ)).toBe(true);
    expect(eventOnDay(allDay, "2026-12-13", TZ)).toBe(false);
    // 22:00–23:00 local on the 10th is already the 11th in UTC.
    const late = ev(sp("2026-12-10 22:00"), sp("2026-12-10 23:00"));
    expect(eventOnDay(late, "2026-12-10", TZ)).toBe(true);
    expect(eventOnDay(late, "2026-12-11", TZ)).toBe(false);
  });
});

describe("week grid (req. 47, D32)", () => {
  const days = weekDays("2026-12-07");

  it("shows 08–18, widened to the week's events", () => {
    expect(hourRange([], days, TZ)).toEqual({ from: 8, to: 18 });
    const early = ev(sp("2026-12-08 07:30"), sp("2026-12-08 08:30"));
    const late = ev(sp("2026-12-09 18:00"), sp("2026-12-09 19:15"));
    expect(hourRange([early, late], days, TZ)).toEqual({ from: 7, to: 20 });
    const allDay = ev("2026-12-08T00:00:00.000Z", "2026-12-08T00:00:00.000Z", { allDay: true });
    expect(hourRange([allDay], days, TZ)).toEqual({ from: 8, to: 18 });
  });

  it("puts overlapping events side by side, and others full width", () => {
    const a = ev(sp("2026-12-10 10:00"), sp("2026-12-10 11:30"));
    const b = ev(sp("2026-12-10 11:00"), sp("2026-12-10 12:00"));
    const c = ev(sp("2026-12-10 11:45"), sp("2026-12-10 12:30"));
    const d = ev(sp("2026-12-10 15:00"), sp("2026-12-10 15:10"));
    const placed = placeDay([a, b, c, d], "2026-12-10", TZ, { from: 8, to: 18 });
    const by = (e: AgendaEvent) => placed.find((p) => p.event.id === e.id)!;
    expect([by(a).column, by(a).columns, by(a).top, by(a).height]).toEqual([0, 2, 120, 90]);
    expect([by(b).column, by(b).columns]).toEqual([1, 2]);
    expect([by(c).column, by(c).columns]).toEqual([0, 2]); // a ended: first free column
    // Short events still get 30 minutes of height.
    expect([by(d).column, by(d).columns, by(d).height]).toEqual([0, 1, 30]);
  });
});

describe("list groups (req. 48, D33)", () => {
  it("groups today onward into this week, next week and later", () => {
    const past = ev(sp("2026-12-09 10:00"), sp("2026-12-09 11:00"));
    const today = ev(sp("2026-12-10 09:00"), sp("2026-12-10 10:00"));
    const sunday = ev(sp("2026-12-13 10:00"), sp("2026-12-13 11:00"));
    const next = ev(sp("2026-12-14 10:00"), sp("2026-12-14 11:00"));
    const later = ev("2027-01-05T00:00:00.000Z", "2027-01-05T00:00:00.000Z", { allDay: true });
    const groups = listGroups([later, next, sunday, today, past], TODAY, TZ);
    expect(groups.map((g) => [g.label, g.events.map((e) => e.id)])).toEqual([
      ["Esta semana", [today.id, sunday.id]],
      ["Próxima semana", [next.id]],
      ["Mais adiante", [later.id]],
    ]);
    expect(listGroups([past], TODAY, TZ)).toEqual([]);
  });
});

describe("panel labels (req. 49)", () => {
  it("writes when, who and the footer", () => {
    const e = ev(sp("2026-12-10 10:00"), sp("2026-12-10 11:30"));
    expect(detailWhen(e, TZ)).toBe("Qui 10/12 · 10:00–11:30");
    const allDay = ev("2026-12-12T00:00:00.000Z", "2026-12-12T00:00:00.000Z", { allDay: true });
    expect(detailWhen(allDay, TZ)).toBe("Sáb 12/12 · Dia todo");
    expect(namesLabel([])).toBe("");
    expect(namesLabel(["Ana"])).toBe("Ana");
    expect(namesLabel(["Ana", "Bruno", "Carla"])).toBe("Ana, Bruno e Carla");
    expect(upcomingText({ count: 10, lastDay: "2027-01-20" })).toBe(
      '10 compromissos encontrados nos seus e-mails, de hoje até 20/01. "Não é um compromisso" tira o item só daqui.',
    );
    expect(upcomingText({ count: 1, lastDay: "2026-12-12" })).toMatch(/^1 compromisso encontrado /);
    expect(upcomingText({ count: 0, lastDay: null })).toMatch(/^Nenhum compromisso/);
  });
});
