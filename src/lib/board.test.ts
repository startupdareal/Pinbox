import { describe, expect, it } from "vitest";
import {
  boardView,
  filterCounts,
  filterFromParam,
  filterParam,
  matchesSearch,
  normalizeSearch,
  onBoardCount,
  type BoardAwaiting,
  type BoardNote,
} from "./board";
import { boardFilters } from "./copy";

let seq = 0;
function note(overrides: Partial<BoardNote> = {}): BoardNote {
  seq += 1;
  return {
    id: `n${seq}`,
    threadId: `t${seq}`,
    category: "NEEDS_REPLY",
    actionKind: null,
    title: "Título",
    summary: "Resumo",
    task: null,
    dueDate: null,
    sortAt: "2026-12-09T10:00:00.000Z",
    messageCount: 1,
    sender: { name: "Ana Ribeiro", email: "ana@example.com", company: "Example" },
    people: ["Ana Ribeiro", "ana@example.com"],
    failed: false,
    resolved: false,
    time: { conversationChars: 0, savedChars: 0, cardChars: 0 },
    ...overrides,
  };
}

describe("the filter in the URL (PRD req. 24)", () => {
  it("round-trips every filter, with All as a clean URL", () => {
    for (const { id } of boardFilters) {
      expect(filterFromParam(filterParam(id))).toBe(id);
    }
    expect(filterParam("ALL")).toBeNull();
    expect(filterParam("DEADLINE")).toBe("prazos");
    expect(filterParam("RESOLVED")).toBe("resolvidos");
  });

  it.each([undefined, null, "", "nada", "DEADLINE"])("falls back to All for %s", (value) => {
    expect(filterFromParam(value)).toBe("ALL");
  });

  it("takes the first value when repeated", () => {
    expect(filterFromParam(["acao", "prazos"])).toBe("NEEDS_ACTION");
  });
});

function awaitingNote(state: BoardAwaiting["state"], sortAt = "2026-12-09T10:00:00.000Z") {
  return note({
    category: "AWAITING_REPLY",
    sortAt,
    awaiting: {
      state,
      outcome: state === "UNDELIVERED" ? "BOUNCED" : "OPEN",
      sentAt: "2026-12-03T13:00:00.000Z",
      lastNudgeAt: null,
      dueAt: "2026-12-08T13:00:00.000Z",
      bouncedAt: null,
      autoReplyAt: null,
      waitFor: "a proposta revisada",
      recipient: { name: "Tomás Ibarra", email: "t@n.example", company: null },
      nudgesInThread: 0,
      nudgesOffChannel: 0,
      gmailUrl: "https://mail.google.com/mail/u/0/#all/abc",
    },
  });
}

describe("Aguardando post-its (PRD 0005 req. 26)", () => {
  const waiting = awaitingNote("WAITING");
  const due = awaitingNote("DUE", "2026-12-08T13:00:00.000Z");
  const bounced = awaitingNote("UNDELIVERED", "2026-12-04T13:00:00.000Z");
  const incoming = note({ sortAt: "2026-12-05T10:00:00.000Z" });
  const notes = [waiting, due, bounced, incoming];

  it("shows only Hora de cobrar and Não foi entregue in Todas, sorted with the others", () => {
    expect(boardView(notes, "ALL", "").notes.map((n) => n.id)).toEqual([
      due.id,
      incoming.id,
      bounced.id,
    ]);
  });

  it("lists every open one under Aguardando and counts Todas as shown", () => {
    const view = boardView(notes, "AWAITING_REPLY", "");
    expect(view.notes).toHaveLength(3);
    expect(view.counts.AWAITING_REPLY).toBe(3);
    expect(view.counts.ALL).toBe(3);
    expect(onBoardCount(notes)).toBe(3);
  });

  it("keeps the filter in the URL as ?filtro=aguardando", () => {
    expect(filterParam("AWAITING_REPLY")).toBe("aguardando");
  });
});

describe("filterCounts", () => {
  it("counts each category and the total", () => {
    const notes = [
      note(),
      note(),
      note({ category: "DEADLINE" }),
      note({ category: "GOOD_TO_KNOW" }),
      note({ category: "DEADLINE", resolved: true }),
    ];
    // Resolved notes count only under Resolvidos (PRD 0002 req. 13).
    expect(filterCounts(notes)).toEqual({
      ALL: 4,
      NEEDS_REPLY: 2,
      NEEDS_ACTION: 0,
      DEADLINE: 1,
      GOOD_TO_KNOW: 1,
      AWAITING_REPLY: 0,
      RESOLVED: 1,
    });
  });
});

describe("search (PRD req. 27)", () => {
  it("ignores case, accents and extra spaces", () => {
    expect(normalizeSearch("  Reunião   de SEXTA ")).toBe("reuniao de sexta");
    expect(matchesSearch(note({ title: "Reunião de sexta" }), "REUNIAO")).toBe(true);
    expect(matchesSearch(note({ title: "Reuniao de sexta" }), "reunião")).toBe(true);
  });

  it("looks at the title, summary, sender and everyone in the thread", () => {
    const n = note({
      title: "Contrato",
      summary: "Falta a assinatura",
      sender: { name: "Carla Mendes", email: "carla@example.org", company: null },
      people: ["Carla Mendes", "carla@example.org", "Diego Moura", "diego@example.com"],
    });
    expect(matchesSearch(n, "contrato")).toBe(true);
    expect(matchesSearch(n, "assinatura")).toBe(true);
    expect(matchesSearch(n, "carla")).toBe(true);
    expect(matchesSearch(n, "diego")).toBe(true);
    expect(matchesSearch(n, "example.org")).toBe(true);
    expect(matchesSearch(n, "boleto")).toBe(false);
  });

  it("needs every word, in any field", () => {
    const n = note({
      title: "Contrato",
      sender: { name: "Carla", email: "c@x.com", company: null },
    });
    expect(matchesSearch(n, "carla contrato")).toBe(true);
    expect(matchesSearch(n, "carla boleto")).toBe(false);
  });

  it("matches everything with an empty query", () => {
    expect(matchesSearch(note(), "   ")).toBe(true);
  });
});

describe("boardView", () => {
  const older = note({ sortAt: "2026-12-01T10:00:00.000Z", title: "Antiga" });
  const newest = note({ sortAt: "2026-12-09T12:00:00.000Z", title: "Nova" });
  const deadline = note({
    category: "DEADLINE",
    sortAt: "2026-12-05T10:00:00.000Z",
    title: "Prazo do contrato",
  });
  const notes = [older, deadline, newest];

  it("shows All by default, newest first (req. 26)", () => {
    const view = boardView(notes, "ALL", "");
    expect(view.notes.map((n) => n.title)).toEqual(["Nova", "Prazo do contrato", "Antiga"]);
    expect([view.shown, view.total]).toEqual([3, 3]);
  });

  it("shows one category when its filter is active", () => {
    const view = boardView(notes, "DEADLINE", "");
    expect(view.notes).toEqual([deadline]);
    expect([view.shown, view.total]).toEqual([1, 1]);
  });

  it("searches inside the active filter; counts stay the board's (D23)", () => {
    const view = boardView(notes, "NEEDS_REPLY", "nova");
    expect(view.notes).toEqual([newest]);
    expect([view.shown, view.total]).toEqual([1, 2]);
    expect(view.counts).toEqual({
      ALL: 3,
      NEEDS_REPLY: 2,
      NEEDS_ACTION: 0,
      DEADLINE: 1,
      GOOD_TO_KNOW: 0,
      AWAITING_REPLY: 0,
      RESOLVED: 0,
    });
  });

  it("orders notes with the same time the same way every time", () => {
    const a = note({ id: "a", sortAt: "2026-12-09T10:00:00.000Z" });
    const b = note({ id: "b", sortAt: "2026-12-09T10:00:00.000Z" });
    expect(boardView([a, b], "ALL", "").notes.map((n) => n.id)).toEqual(["b", "a"]);
    expect(boardView([b, a], "ALL", "").notes.map((n) => n.id)).toEqual(["b", "a"]);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...notes];
    boardView(notes, "ALL", "");
    expect(notes).toEqual(copy);
  });
});

describe("boardView: Resolvidos (PRD 0002 req. 13)", () => {
  it("keeps resolved notes out of Todas and the categories, and lists them under Resolvidos", () => {
    const open = note({ title: "Aberta", category: "DEADLINE" });
    const done = note({ title: "Feita", category: "DEADLINE", resolved: true });
    expect(boardView([open, done], "ALL", "").notes.map((n) => n.title)).toEqual(["Aberta"]);
    expect(boardView([open, done], "DEADLINE", "").notes.map((n) => n.title)).toEqual(["Aberta"]);
    const resolved = boardView([open, done], "RESOLVED", "");
    expect(resolved.notes.map((n) => n.title)).toEqual(["Feita"]);
    expect(resolved.total).toBe(1);
    expect(boardView([open, done], "RESOLVED", "aberta").shown).toBe(0);
  });
});
