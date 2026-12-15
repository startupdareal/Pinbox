import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAgendaParams } from "@/lib/agenda";
import { DEMO_BASE, inDemo, routes, sidebarSection } from "@/lib/routes";
import {
  demoAgendaActions,
  demoBoardActions,
  demoBoardName,
  demoCreateBoard,
  demoNoteActions,
  demoNudgeActions,
  demoSaveConnection,
  demoSaveSettings,
  demoTestConnection,
  finishBuilds,
  DEMO_BUILD_MS,
} from "./actions";
import { getState, getWorld, resetForTests } from "./store";
import { READING_CPM, TRIAGE_SECONDS } from "@/lib/time-saved";
import { boardWeek } from "@/lib/stats";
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
    const talk = conversation(getWorld(), getState(), data.notes[0].threadId, NOW);
    expect(talk?.title).toBe(data.notes[0].title);
    // The seed's timeline has full times; the page gets days.
    expect(talk?.timeline.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date))).toBe(true);
    expect(conversation(getWorld(), getState(), "nope", NOW)).toBeNull();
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
    expect(all.ledger.buckets.length).toBeGreaterThanOrEqual(8);
    expect(all.ledger.buckets.every((b) => b.minutes > 0)).toBe(true);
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

describe("demo Stats: the ledger's rules (PRD 0004)", () => {
  it("counts every note read in the period once: post-its as avoided reading, ignored as triage", () => {
    const world = getWorld();
    const stats = statsData(world, getState(), "30", NOW).overview;
    const { ledger } = stats;
    expect(ledger.total).toBeCloseTo(ledger.avoided + ledger.triage);
    expect(ledger.triage).toBeCloseTo((ledger.ignored * TRIAGE_SECONDS) / 60);
    expect(ledger.buckets.reduce((sum, b) => sum + b.minutes, 0)).toBeCloseTo(ledger.total);
    const slices = Object.values(ledger.bySource).reduce((sum, m) => sum + m, 0);
    expect(slices).toBeCloseTo(ledger.total);
    expect(ledger.ignored).toBeGreaterThan(0);
    expect(ledger.avoided).toBeGreaterThan(ledger.triage);
    // Coverage leaves rejected post-its out; "created" keeps them (D81).
    expect(stats.coverage.postIts).toBeLessThanOrEqual(stats.trust.created);
    expect(stats.coverage.postIts).toBeGreaterThan(0);
  });

  it("resolving changes no time; rejecting takes that post-it out, undo brings it back", async () => {
    const before = statsData(getWorld(), getState(), "30", NOW).overview;
    const [first, second] = board().notes.filter((n) => !n.resolved);

    expect((await run(demoNoteActions.done(first.id))).ok).toBe(true);
    const resolved = statsData(getWorld(), getState(), "30", NOW).overview;
    expect(resolved.ledger).toEqual(before.ledger);
    expect(resolved.coverage.resolved).toBe(before.coverage.resolved + 1);

    const rejected = await run(demoNoteActions.reject(second.id, ["BAD_SUMMARY"]));
    expect(rejected.ok).toBe(true);
    const after = statsData(getWorld(), getState(), "30", NOW).overview;
    const share = second.time.savedChars / READING_CPM;
    expect(after.ledger.avoided).toBeCloseTo(before.ledger.avoided - share);
    expect(after.trust.rejected).toBe(before.trust.rejected + 1);
    // Still a post-it created in the period (D81).
    expect(after.trust.created).toBe(before.trust.created);

    if (!rejected.ok) return;
    expect(await run(demoNoteActions.undo(rejected.eventId))).toEqual({ ok: true });
    const undone = statsData(getWorld(), getState(), "30", NOW).overview;
    expect(undone.ledger.avoided).toBeCloseTo(before.ledger.avoided);
  });
});

describe("demo board: the 7-day line (PRD 0004 req. 29, D83)", () => {
  it("shows Stats' 7 dias: Tempo de volta, post-its created and rejected", async () => {
    const week = () => boardWeek(statsData(getWorld(), getState(), "7", NOW).overview);
    const before = week();
    const stats = statsData(getWorld(), getState(), "7", NOW).overview;
    expect(before).toEqual({
      minutes: stats.ledger.total,
      postIts: stats.trust.created,
      rejected: stats.trust.rejected,
    });
    expect(before!.postIts).toBeGreaterThan(0);

    const note = board().notes.find((n) => !n.resolved)!;
    expect((await run(demoNoteActions.reject(note.id, ["WRONG_CATEGORY"]))).ok).toBe(true);
    expect(week()!.rejected).toBe(before!.rejected + 1);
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

  it("hides Para saber when it's switched off, even a note moved onto the board (D13)", async () => {
    const [first, second] = skippedItems(getWorld(), getState(), NOW).filter(
      (i) => i.reason === "NEWSLETTER" || i.reason === "PROMOTION",
    );
    expect(await run(demoNoteActions.moveToBoard(first.noteId))).toEqual({
      ok: true,
      eventId: expect.any(String),
    });
    expect(board().notes.find((n) => n.id === first.noteId)?.category).toBe("GOOD_TO_KNOW");

    expect(await run(demoSaveSettings({ showGoodToKnow: false }))).toEqual({ ok: true });
    expect(board().notes.filter((n) => n.category === "GOOD_TO_KNOW")).toEqual([]);
    expect(board().hiddenCategories).toContain("GOOD_TO_KNOW");
    // Moved while it's off: the action says where it went.
    expect(await run(demoNoteActions.moveToBoard(second.noteId))).toEqual({
      ok: true,
      eventId: expect.any(String),
      offCategory: "GOOD_TO_KNOW",
    });

    expect(await run(demoSaveSettings({ showGoodToKnow: true }))).toEqual({ ok: true });
    const ids = board().notes.map((n) => n.id);
    expect(ids).toContain(first.noteId);
    expect(ids).toContain(second.noteId);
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

describe("demo: Aguardando resposta (PRD 0005 req. 41)", () => {
  // NOW is Friday 11/12, 12:00 in São Paulo.
  const awaitingNotes = () => board().notes.filter((n) => n.category === "AWAITING_REPLY");
  const byTitle = (title: string) => {
    const note = awaitingNotes().find((n) => n.title === title);
    if (!note) throw new Error(`no post-it "${title}"`);
    return note;
  };
  const TOMAS = "Proposta de renovação enviada à Northwind";
  const LENA = "Orçamento pedido à Fischer Design";
  const ACME = "Reembolso pedido ao Acme Financeiro";

  it("puts the design's three post-its on the board, with dates from today", () => {
    const tomas = byTitle(TOMAS);
    expect(tomas.awaiting).toMatchObject({
      state: "DUE",
      waitFor: "aprovação da proposta",
      recipient: { name: "Tomás Ibarra", company: "Northwind" },
      nudgesInThread: 0,
    });
    // Sent six days before today.
    expect(tomas.summary).toContain("em 05/12");
    expect(byTitle(LENA).awaiting).toMatchObject({
      state: "WAITING",
      waitFor: "orçamento e prazo",
    });
    const acme = byTitle(ACME).awaiting!;
    expect(acme).toMatchObject({ state: "DUE", nudgesInThread: 1, nudgesOffChannel: 0 });
    expect(acme.autoReplyAt).not.toBeNull();
    // A week later the dates move with today: Tomás is still the oldest, and still due.
    resetForTests(new Date(NOW.getTime() + 7 * 86_400_000));
    vi.setSystemTime(new Date(NOW.getTime() + 7 * 86_400_000));
    expect(byTitle(TOMAS).summary).toContain("em 12/12");
  });

  it("writes the fixed text and opens no Gmail tab", async () => {
    const tomas = byTitle(TOMAS);
    const answer = await run(demoNudgeActions.write(tomas.id));
    expect(answer).toEqual({
      ok: true,
      text: "Oi, Tomás. Passando para saber se você conseguiu ver a proposta de renovação que enviei em 05/12. Se precisar de algum ajuste no valor, me avise. Obrigado!",
    });
    // The dialog calls this instead of opening the thread (the demo's isn't in any Gmail).
    expect(demoNudgeActions.openTab).toBeTypeOf("function");
    expect(demoNudgeActions.openTab!(tomas.awaiting!.gmailUrl)).toBeUndefined();
    // Only open cycles get a text.
    expect(await run(demoNudgeActions.write(board().notes[0].id))).toEqual({ ok: false });
  });

  it("'Já cobrei por outro canal' starts the wait over, keeps it, and Desfazer undoes it", async () => {
    const acme = byTitle(ACME);
    const result = await run(demoNudgeActions.offChannel(acme.id));
    expect(result).toMatchObject({ ok: true, businessDays: 3 });
    expect(byTitle(ACME).awaiting).toMatchObject({
      state: "WAITING",
      nudgesInThread: 1,
      nudgesOffChannel: 1,
    });
    // Kept with the visitor's other changes (localStorage in the browser).
    expect(getState().nudges).toMatchObject([{ noteId: acme.id }]);
    if (!result.ok) throw new Error("expected ok");
    expect(await run(demoNudgeActions.undoOffChannel(result.nudgeId))).toEqual({ ok: true });
    expect(byTitle(ACME).awaiting).toMatchObject({ state: "DUE", nudgesOffChannel: 0 });
  });

  it("✓ closes the cycle into Resolvidos and 👎 counts in the Aguardando row; both undo", async () => {
    const tomas = byTitle(TOMAS);
    const done = await run(demoNoteActions.done(tomas.id));
    expect(byTitle(TOMAS)).toMatchObject({
      resolved: true,
      awaiting: { state: null, outcome: "CLOSED_BY_USER" },
    });
    // A closed cycle takes no follow-up.
    expect(await run(demoNudgeActions.offChannel(tomas.id))).toEqual({ ok: false });
    if (!done.ok) throw new Error("expected ok");
    await run(demoNoteActions.undo(done.eventId));
    expect(byTitle(TOMAS).awaiting).toMatchObject({ state: "DUE", outcome: "OPEN" });

    const lena = byTitle(LENA);
    await run(demoNoteActions.reject(lena.id, ["WRONG_CATEGORY"]));
    expect(awaitingNotes().some((n) => n.id === lena.id)).toBe(false);
    const { rejections } = statsData(getWorld(), getState(), "7", new Date());
    expect(rejections.byCategory.AWAITING_REPLY.rejected).toBe(1);
    expect(rejections.matrix.AWAITING_REPLY.WRONG_CATEGORY).toBe(1);
  });

  it("shows who owes a reply in Contacts, and the conversation page from rules", () => {
    const rows = contactRows(getWorld(), getState(), NOW);
    const tomas = rows.find((r) => r.email === "tomas@northwind.example")!;
    expect(tomas.status.kind).toBe("AWAITING_REPLY");
    expect(tomas.openTopic?.title).toBe(TOMAS);

    const acme = byTitle(ACME);
    const page = conversation(getWorld(), getState(), acme.threadId, NOW)!;
    expect(page.awaiting).toMatchObject({ noteId: acme.id, state: "DUE", nudgesInThread: 1 });
    expect(page.whyFlagged.some((r) => r.startsWith("Resposta automática em"))).toBe(true);
  });

  it("follows the Stats rules: cycles in created, the fifth tile and the closed row", () => {
    const { overview } = statsData(getWorld(), getState(), "30", NOW);
    expect(overview.coverage.awaiting).not.toBeNull();
    const closed = overview.closed!;
    expect(closed.started).toBe(overview.coverage.awaiting!.started);
    expect(closed.answered).toBeGreaterThan(0);
    expect(closed.answered).toBeLessThanOrEqual(closed.started);
    expect(closed.nudgesWorked).toBeLessThanOrEqual(closed.nudgesMade);
    expect(closed.meanAnswerDays).toBeGreaterThan(0);
    // "created" counts the cycles, and Rejeitados divides by the same number (D108).
    const { rejections } = statsData(getWorld(), getState(), "30", NOW);
    expect(rejections.byCategory.AWAITING_REPLY.postIts).toBe(closed.started);
    expect(rejections.postIts).toBe(overview.trust.created);
    // Aguardando notes write no time (req. 10): the pie has no slice for them.
    expect(Object.keys(overview.ledger.bySource)).not.toContain("AWAITING_REPLY");
  });

  it("says in the summary that two people haven't replied", () => {
    expect(getWorld().dailySummary.text).toContain("E duas pessoas ainda não responderam você.");
  });

  it("hides them all when the switch is off", async () => {
    await run(demoSaveSettings({ showAwaitingReply: false }));
    expect(awaitingNotes()).toHaveLength(0);
    expect(board().hiddenCategories).toContain("AWAITING_REPLY");
    const tomas = contactRows(getWorld(), getState(), NOW).find(
      (r) => r.email === "tomas@northwind.example",
    );
    expect(tomas?.status.kind).not.toBe("AWAITING_REPLY");
    expect(statsData(getWorld(), getState(), "7", NOW).overview.closed).toBeNull();
  });
});
