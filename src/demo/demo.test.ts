import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAgendaParams } from "@/lib/agenda";
import { DEMO_BASE, inDemo, routes, sidebarSection } from "@/lib/routes";
import {
  demoAgendaActions,
  demoBoardActions,
  demoBoardName,
  demoCreateBoard,
  demoNoteActions,
  demoSaveConnection,
  demoSaveSettings,
  demoTestConnection,
  finishBuilds,
  DEMO_BUILD_MS,
} from "./actions";
import { getState, getWorld, resetForTests } from "./store";
import { READING_CPM, savedMinutes } from "@/lib/time-saved";
import {
  agendaData,
  boardData,
  contactRows,
  conversation,
  customBoardNotes,
  skippedItems,
  statsData,
} from "./views";
import { buildWorld } from "./world";

const NOW = new Date("2026-12-11T15:00:00Z");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The demo's actions pause like a server; run their timers out. */
async function run<T>(promise: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return promise;
}

const board = () => boardData(getWorld(), getState(), new Date(), null);
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  resetForTests(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  resetForTests();
});

describe("demo world", () => {
  it("keeps the same ids on another day, so saved changes still apply", () => {
    const today = buildWorld(NOW);
    const later = buildWorld(new Date(NOW.getTime() + 9 * 86_400_000));
    expect(later.notes.map((n) => n.id)).toEqual(today.notes.map((n) => n.id));
    expect(later.events.map((e) => e.id)).toEqual(today.events.map((e) => e.id));
    expect(later.board.id).toBe(today.board.id);
  });

  it("uses UUID-shaped ids, as the screens and URL parsers expect", () => {
    const world = getWorld();
    for (const id of [
      ...world.threads.map((t) => t.id),
      ...world.notes.map((n) => n.id),
      ...world.events.map((e) => e.id),
      world.board.id,
    ]) {
      expect(id).toMatch(UUID);
    }
    const event = world.events[0];
    expect(parseAgendaParams({ evento: event.id }, "2026-12-11").eventId).toBe(event.id);
  });
});

describe("demo screens", () => {
  it("shows the seed's board, skipped list, contacts and a conversation", () => {
    const data = board();
    expect(data.notes.length).toBeGreaterThan(5);
    expect(data.notes.every((n) => n.category !== ("SKIPPED" as string))).toBe(true);
    expect(skippedItems(getWorld(), getState(), NOW).length).toBeGreaterThan(0);
    expect(contactRows(getWorld(), getState(), NOW).length).toBeGreaterThan(0);
    const talk = conversation(getWorld(), getState(), data.notes[0].threadId);
    expect(talk?.title).toBe(data.notes[0].title);
    // The seed's timeline has full times; the page gets days.
    expect(talk?.timeline.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date))).toBe(true);
    expect(conversation(getWorld(), getState(), "nope")).toBeNull();
  });

  it("fills the board, the Agenda and eight weeks of Stats", () => {
    expect(board().notes.filter((n) => !n.resolved).length).toBeGreaterThanOrEqual(18);
    const agenda = agendaData(
      getWorld(),
      getState(),
      { view: "lista" as const, week: "2026-12-07", eventId: null },
      NOW,
    );
    expect(agenda.upcoming.count).toBeGreaterThan(10);
    const all = statsData(getWorld(), getState(), "tudo", NOW).overview;
    expect(all.range.bucket).toBe("week");
    expect(all.timeSaved.buckets.length).toBeGreaterThanOrEqual(8);
    expect(all.timeSaved.buckets.every((b) => b.minutes > 0)).toBe(true);
  });

  it('pins the moving threads to "Mudança de janeiro"', () => {
    const [seedBoard] = getState().boards;
    expect(seedBoard.name).toBe("Mudança de janeiro");
    const titles = customBoardNotes(getWorld(), getState(), seedBoard, NOW).map((n) => n.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Aviso de renovação do aluguel",
        "A transportadora precisa da data e do número de caixas",
        "Assinar o contrato do apartamento novo",
        "Escolher o horário da vistoria de saída",
        "Agendar a instalação da internet no endereço novo",
        "Regras de mudança do prédio novo",
        "Proposta do seguro residencial vence em breve",
      ]),
    );
  });
});

describe("demo Stats: every generated post-it counts once", () => {
  it("adds up every note created in the period, open, resolved, expired or rejected", () => {
    const world = getWorld();
    const stats = statsData(world, getState(), "30", NOW).overview;
    const from = new Date(`${stats.range.from}T00:00:00-03:00`);
    const inPeriod = world.notes.filter((n) => n.createdAt >= from);
    const postIts = inPeriod.filter((n) => n.llmCategory !== "SKIPPED");
    expect(new Set(postIts.map((n) => n.status))).toEqual(
      new Set(["OPEN", "DONE", "EXPIRED", "REJECTED"]),
    );
    expect(stats.timeSaved.postIts).toBe(postIts.length);
    expect(stats.timeSaved.skipped).toBe(inPeriod.length - postIts.length);
    // Ignorados count their whole conversation by its characters (2026-12-12).
    const skipped = inPeriod.filter((n) => n.llmCategory === "SKIPPED");
    expect(skipped.every((n) => n.threadChars > 0)).toBe(true);
    const minutes =
      postIts.reduce((sum, n) => sum + savedMinutes(n), 0) +
      skipped.reduce((sum, n) => sum + n.threadChars / READING_CPM, 0);
    expect(stats.timeSaved.totalMinutes).toBeCloseTo(minutes);
    expect(stats.timeSaved.bySource.SKIPPED).toBeCloseTo(
      skipped.reduce((sum, n) => sum + n.threadChars / READING_CPM, 0),
    );
  });

  it("doesn't change when a note is resolved or rejected: the ✓ only shows its share", async () => {
    const before = statsData(getWorld(), getState(), "30", NOW).overview.timeSaved;
    const [first, second] = board().notes.filter((n) => !n.resolved);
    expect((await run(demoNoteActions.done(first.id))).ok).toBe(true);
    expect((await run(demoNoteActions.reject(second.id, ["BAD_SUMMARY"]))).ok).toBe(true);
    expect(statsData(getWorld(), getState(), "30", NOW).overview.timeSaved).toEqual(before);
  });
});

describe("demo actions", () => {
  it("resolves a note, and Desfazer puts it back", async () => {
    const note = board().notes.find((n) => !n.resolved)!;
    const result = await run(demoNoteActions.done(note.id));
    expect(result.ok).toBe(true);
    expect(board().notes.find((n) => n.id === note.id)?.resolved).toBe(true);
    if (!result.ok) return;
    expect(await run(demoNoteActions.undo(result.eventId))).toEqual({ ok: true });
    expect(board().notes.find((n) => n.id === note.id)?.resolved).toBe(false);
    expect(getState().feedback).toEqual([]);
  });

  it("rejects a note with its reasons, and Stats › Rejeitados counts it", async () => {
    const note = board().notes.find((n) => !n.resolved)!;
    const before = statsData(getWorld(), getState(), "7", NOW).overview.rejected;
    expect(await run(demoNoteActions.reject(note.id, []))).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect((await run(demoNoteActions.reject(note.id, ["BAD_SUMMARY"]))).ok).toBe(true);
    expect(board().notes.some((n) => n.id === note.id)).toBe(false);
    const stats = statsData(getWorld(), getState(), "7", NOW);
    expect(stats.overview.rejected).toBe(before + 1);
    expect(stats.rejections.recent[0].title).toBe(note.title);
  });

  it("moves a skipped e-mail to the board", async () => {
    const item = skippedItems(getWorld(), getState(), NOW)[0];
    expect((await run(demoNoteActions.moveToBoard(item.noteId))).ok).toBe(true);
    expect(board().notes.some((n) => n.id === item.noteId)).toBe(true);
    expect(skippedItems(getWorld(), getState(), NOW).some((i) => i.noteId === item.noteId)).toBe(
      false,
    );
  });

  it("hides an Agenda event and brings it back", async () => {
    const params = { view: "lista" as const, week: "2026-12-07", eventId: null };
    const first = agendaData(getWorld(), getState(), params, NOW).events[0];
    const hidden = await run(demoAgendaActions.hide(first.id));
    expect(hidden.ok).toBe(true);
    expect(agendaData(getWorld(), getState(), params, NOW).events.map((e) => e.id)).not.toContain(
      first.id,
    );
    if (!hidden.ok) return;
    expect(await run(demoAgendaActions.undoHide(hidden.feedbackId))).toEqual({ ok: true });
    expect(agendaData(getWorld(), getState(), params, NOW).events[0].id).toBe(first.id);
  });

  it("applies the Settings switches to the board, and refuses unknown fields", async () => {
    const before = board().notes.length;
    expect(await run(demoSaveSettings({ showNewsletters: true }))).toEqual({ ok: true });
    expect(board().notes.length).toBeGreaterThan(before);
    expect(await run(demoSaveSettings({ readWindowDays: 2 }))).toEqual({ ok: false });
    expect(await run(demoSaveSettings({ isAdmin: true }))).toEqual({ ok: false });
  });

  it("checks the AI connection fields and keeps only the key's last 4 characters", async () => {
    expect(await run(demoTestConnection(form({ provider: "ANTHROPIC" })))).toMatchObject({
      ok: false,
      fieldErrors: { model: expect.any(String), apiKey: expect.any(String) },
    });
    const key = "demo-key-not-real-1234";
    const saved = await run(
      demoSaveConnection(form({ provider: "ANTHROPIC", model: "claude-opus-5-5", apiKey: key })),
    );
    expect(saved).toEqual({ ok: true, model: "claude-opus-5-5" });
    expect(getState().connection).toMatchObject({ provider: "ANTHROPIC", apiKeyLast4: "1234" });
    expect(JSON.stringify(getState())).not.toContain(key);
  });

  it("builds a custom board from the goal, then renames and deletes it", async () => {
    const created = await run(demoCreateBoard("Fechar as renovações de contrato até o fim do ano"));
    if (!created.ok) throw new Error(created.error);
    const building = () => getState().boards.find((b) => b.id === created.boardId)!;
    expect(building().buildState).toBe("BUILDING");

    vi.setSystemTime(Date.now() + DEMO_BUILD_MS);
    finishBuilds();
    expect(building()).toMatchObject({ buildState: "READY", name: "Fechar as renovações" });
    expect(building().pins.length).toBeGreaterThan(0);

    expect(await run(demoBoardActions.rename(created.boardId, "  "))).toMatchObject({ ok: false });
    expect(await run(demoBoardActions.rename(created.boardId, "Renovações"))).toEqual({ ok: true });
    expect(building().name).toBe("Renovações");
    expect(await run(demoBoardActions.remove(created.boardId))).toEqual({ ok: true });
    expect(getState().boards.some((b) => b.id === created.boardId)).toBe(false);
  });

  it("refuses a goal that is too short", async () => {
    expect(await run(demoCreateBoard("curto"))).toMatchObject({ ok: false });
  });
});

describe("demo names and routes", () => {
  it("drops a dangling connector from the board's name", () => {
    expect(demoBoardName("Contratar duas pessoas para o time")).toBe("Contratar duas pessoas");
    expect(demoBoardName("Mudança de apartamento em janeiro")).toBe("Mudança de apartamento");
  });

  it("leaves the app's links alone outside the demo and marks /demo pages in the sidebar", () => {
    expect(inDemo()).toBe(false);
    expect(routes.board).toBe("/quadro");
    expect(sidebarSection(`${DEMO_BASE}/quadros/abc`)).toEqual({
      kind: "custom-board",
      boardId: "abc",
    });
    expect(sidebarSection(`${DEMO_BASE}/conversa/x`)).toEqual({ kind: "board" });
  });
});
