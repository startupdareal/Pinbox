import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteStatus } from "@/generated/prisma/client";
import {
  acceptSuggestion,
  dismissSuggestion,
  undoSuggestion,
  type AcceptDeps,
} from "@/server/boards/answer-suggestion";
import {
  expireShownSuggestions,
  markSuggestionsShown,
  readSuggestionBatch,
  runSuggestBoards,
  startSuggestions,
  type StartSuggestionsDeps,
  type SuggestBoardsDeps,
} from "@/server/boards/suggest";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { generateJson } from "@/server/llm/gateway";
import type { AdapterRequest } from "@/server/llm/types";
import { LlmNotConnectedError } from "@/server/llm/user-llm";
import { createLogger } from "@/server/log";
import { recentSuggestions, suggestionTotals } from "@/server/queries/stats";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
// Monday 14 Dec 2026, 15:00 in São Paulo.
const NOW = new Date("2026-12-14T18:00:00Z");
const BATCH = "0193c0de-0000-7000-8000-000000000001";
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
  await db.llmConnection.create({ data: { userId, provider: "OLLAMA", status: "CONNECTED" } });
});
afterAll(() => db.$disconnect());

const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 60 * 60 * 1000);

/** A thread with an open note, the sender as a contact, inside the 7-day window by default. */
async function note(
  title: string,
  opts: {
    category?: NoteCategory;
    status?: NoteStatus;
    at?: Date;
    person?: { name: string; company: string };
    user?: string;
    createdAt?: Date;
  } = {},
) {
  seq += 1;
  const owner = opts.user ?? userId;
  const at = opts.at ?? hoursAgo(seq);
  const person = opts.person ?? { name: "Dana Reyes", company: "Northwind" };
  const contact = await db.contact.create({
    data: {
      userId: owner,
      email: `pessoa${seq}@northwind.example`,
      name: person.name,
      company: person.company,
      lastEmailAt: at,
    },
  });
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `g${seq}`,
      subject: `ASSUNTO-SECRETO-${seq}`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
      contacts: { create: { contactId: contact.id, lastSeenAt: at } },
    },
  });
  const category = opts.category ?? "NEEDS_REPLY";
  await db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory: category,
      category,
      status: opts.status ?? "OPEN",
      title,
      summary: `Resumo: ${title}`,
      sortAt: at,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
    },
  });
  return thread.id;
}

const fourNotes = async () => [
  await note("Renovação da Northwind"),
  await note("Pedido do 1º tri da Northwind"),
  await note("Orçamento da Fischer Design", { person: { name: "Lena", company: "Fischer" } }),
  await note("NDA da Fischer Design", { person: { name: "Lena", company: "Fischer" } }),
];

const suggestion = (name: string, noteIds: string[], about = "Proposta para o Tomás") => ({
  name,
  goal: `Acompanhar ${name.toLowerCase()} até o fim`,
  about,
  noteIds,
});

function suggestDeps(replies: FakeReply[], connected = true) {
  const adapter = createFakeAdapter(replies);
  const log = createLogger({ level: "error", sink: () => {} });
  const d: SuggestBoardsDeps = {
    db,
    generate: async (_userId, input) => {
      if (!connected) throw new LlmNotConnectedError();
      const result = await generateJson(
        { ...input, connection: { provider: "OLLAMA", model: "llama3.1" } },
        { adapters: { OLLAMA: adapter }, log },
      );
      return { ...result, provider: "OLLAMA" };
    },
    now: () => NOW,
    log,
  };
  return { deps: d, adapter };
}

const answer = (suggestions: ReturnType<typeof suggestion>[]) => JSON.stringify({ suggestions });

/** A fake pg-boss: jobs live in an array; findJobs matches `data` like `@>`. */
function fakeBoss(jobs: { state: string; createdOn: Date; data: Record<string, string> }[] = []) {
  const sent: { name: string; data: Record<string, string> }[] = [];
  const boss = {
    findJobs: async (_name: string, options: { data?: Record<string, string> } = {}) =>
      jobs
        .filter(({ data }) =>
          Object.entries(options.data ?? {}).every(([key, value]) => data[key] === value),
        )
        .map((job, i) => ({ id: `job-${i}`, ...job })),
    send: async (name: string, data: Record<string, string>) => {
      sent.push({ name, data });
      jobs.push({ state: "created", createdOn: NOW, data });
      return `job-${jobs.length}`;
    },
  };
  return { boss, sent, jobs };
}

function startDeps(boss: ReturnType<typeof fakeBoss>["boss"], now = NOW): StartSuggestionsDeps {
  return {
    db,
    boss: async () => boss as never,
    now: () => now,
    newId: () => BATCH,
  };
}

async function saveBatch(batchId: string, names: string[], createdAt = hoursAgo(1)) {
  const threadId = await note(`Base ${batchId.slice(-4)}`, { createdAt: hoursAgo(48) });
  for (const [index, name] of names.entries()) {
    await db.boardSuggestion.create({
      data: {
        userId,
        batchId,
        position: index + 1,
        name,
        goal: `Acompanhar ${name}`,
        about: `Sobre ${name}`,
        noteCount: 2,
        promptVersion: "board-suggest.v1",
        createdAt,
        notes: { create: [{ threadId }] },
      },
    });
  }
}

describe("runSuggestBoards (req. 12–15)", () => {
  it("sends stored note fields only, never email text or addresses (D183, D203)", async () => {
    await fourNotes();
    let request: AdapterRequest | undefined;
    const { deps } = suggestDeps([
      (r) => {
        request = r;
        return answer([]);
      },
    ]);
    await runSuggestBoards(userId, BATCH, deps);
    const sent = `${request!.system}\n${request!.prompt}`;
    expect(sent).toContain("Renovação da Northwind");
    expect(sent).toContain("Resumo: Pedido do 1º tri da Northwind");
    expect(sent).toContain("Dana Reyes, Northwind");
    expect(sent).toContain('"id":"n1"');
    expect(sent).not.toMatch(/ASSUNTO-SECRETO|@northwind\.example|@exemplo\.com\.br/);
    expect(sent).toContain("Brazilian Portuguese");
  });

  it("reads open notes in the saved window only, newest first, at most 60", async () => {
    await fourNotes();
    await note("Já resolvido", { status: "DONE" });
    await note("Antigo", { at: hoursAgo(8 * 24) });
    await note("Newsletter", { category: "SKIPPED" });
    for (let i = 0; i < 60; i++) await note(`Extra ${i}`, { at: hoursAgo(100 + i) });
    let prompt = "";
    const { deps } = suggestDeps([
      (r) => {
        prompt = r.prompt;
        return answer([]);
      },
    ]);
    await runSuggestBoards(userId, BATCH, deps);
    expect(prompt).not.toMatch(/Já resolvido|Antigo|Newsletter/);
    expect(prompt).toContain('"id":"n60"');
    expect(prompt).not.toContain('"id":"n61"');
    // Newest first: the four from the last hours come before the extras.
    expect(prompt.indexOf("Renovação da Northwind")).toBeLessThan(prompt.indexOf("Extra 0"));
  });

  it("checks, sorts and saves the batch with its threads and reasons", async () => {
    const [a, b, c, d] = await fourNotes();
    await db.customBoard.create({
      data: { userId, name: "Viagem a Lisboa", goal: "Planejar a viagem" },
    });
    const { deps } = suggestDeps([
      answer([
        suggestion("Fischer Design", ["n3", "n4"], "Orçamento e NDA com a Fischer."),
        suggestion("Renovação Northwind", ["n1", "n2", "n3"]),
        suggestion("viagem a lisboa", ["n1", "n2"]), // an existing board
        suggestion("Inventado", ["n1", "n99"]), // one known note only
      ]),
    ]);
    await expect(runSuggestBoards(userId, BATCH, deps)).resolves.toEqual({
      status: "saved",
      count: 2,
    });
    const saved = await db.boardSuggestion.findMany({
      where: { batchId: BATCH },
      orderBy: { position: "asc" },
      include: { notes: true },
    });
    expect(saved.map((s) => [s.position, s.name, s.noteCount, s.status])).toEqual([
      [1, "Renovação Northwind", 3, "PENDING"],
      [2, "Fischer Design", 2, "PENDING"],
    ]);
    expect(saved[1].about).toBe("Orçamento e NDA com a Fischer");
    expect(saved[0].notes.map((n) => n.threadId).sort()).toEqual([a, b, c].sort());
    expect(saved[1].notes.map((n) => n.threadId).sort()).toEqual([c, d].sort());
    expect(saved[0]).toMatchObject({ promptVersion: "board-suggest.v1", createdAt: NOW });
  });

  it("drops names dismissed in the last 30 days, not older ones (req. 22, D187)", async () => {
    await fourNotes();
    await saveBatch("0193c0de-0000-7000-8000-0000000000aa", [
      "Renovação Northwind",
      "Fischer Design",
    ]);
    await db.boardSuggestion.updateMany({
      where: { name: "Renovação Northwind" },
      data: { status: "DISMISSED", answeredAt: hoursAgo(24 * 29) },
    });
    await db.boardSuggestion.updateMany({
      where: { name: "Fischer Design" },
      data: { status: "DISMISSED", answeredAt: hoursAgo(24 * 31) },
    });
    let prompt = "";
    const { deps } = suggestDeps([
      (r) => {
        prompt = r.prompt;
        return answer([
          suggestion("RENOVACAO northwind", ["n1", "n2"]),
          suggestion("Fischer Design", ["n3", "n4"]),
        ]);
      },
    ]);
    await runSuggestBoards(userId, BATCH, deps);
    expect(prompt).toMatch(/<dismissed>\nRenovação Northwind\n<\/dismissed>/);
    const names = (await db.boardSuggestion.findMany({ where: { batchId: BATCH } })).map(
      (s) => s.name,
    );
    expect(names).toEqual(["Fischer Design"]);
  });

  it("expires the user's pending cards from older batches (D208)", async () => {
    await fourNotes();
    const old = "0193c0de-0000-7000-8000-0000000000bb";
    await saveBatch(old, ["Antiga A", "Antiga B"]);
    await db.boardSuggestion.updateMany({
      where: { name: "Antiga B" },
      data: { status: "ACCEPTED" },
    });
    const { deps } = suggestDeps([answer([suggestion("Renovação Northwind", ["n1", "n2"])])]);
    await runSuggestBoards(userId, BATCH, deps);
    const states = await db.boardSuggestion.findMany({
      where: { batchId: old },
      orderBy: { position: "asc" },
    });
    expect(states.map((s) => s.status)).toEqual(["EXPIRED", "ACCEPTED"]);
  });

  it("saves nothing, and expires nothing, when no theme survives", async () => {
    await fourNotes();
    await saveBatch("0193c0de-0000-7000-8000-0000000000cc", ["Antiga"]);
    const { deps } = suggestDeps([answer([suggestion("Só uma", ["n1"])])]);
    await expect(runSuggestBoards(userId, BATCH, deps)).resolves.toEqual({ status: "none" });
    expect(await db.boardSuggestion.count({ where: { batchId: BATCH } })).toBe(0);
    expect(await db.boardSuggestion.count({ where: { status: "PENDING" } })).toBe(1);
  });

  it("doesn't call the AI with fewer than 4 open notes (D194), and throws without a connection", async () => {
    await note("Uma");
    const { deps, adapter } = suggestDeps([answer([])]);
    await expect(runSuggestBoards(userId, BATCH, deps)).resolves.toEqual({ status: "too_few" });
    expect(adapter.calls).toHaveLength(0);
    await fourNotes();
    await expect(
      runSuggestBoards(userId, BATCH, suggestDeps([], false).deps),
    ).rejects.toBeInstanceOf(LlmNotConnectedError);
  });

  it("is refused by the database outside the PRD's limits", async () => {
    const threadId = await note("Base");
    const base = {
      userId,
      batchId: BATCH,
      position: 1,
      name: "Nome",
      goal: "Um objetivo longo o bastante",
      about: "Sobre",
      noteCount: 2,
      promptVersion: "board-suggest.v1",
    };
    await expect(db.boardSuggestion.create({ data: { ...base, position: 4 } })).rejects.toThrow();
    await expect(
      db.boardSuggestion.create({ data: { ...base, name: "x".repeat(41) } }),
    ).rejects.toThrow();
    await expect(db.boardSuggestion.create({ data: { ...base, noteCount: 1 } })).rejects.toThrow();
    await expect(
      db.boardSuggestion.create({ data: { ...base, notes: { create: [{ threadId }] } } }),
    ).resolves.toBeTruthy();
  });
});

describe("startSuggestions (req. 16–18, D202, D204, D205)", () => {
  it("answers no_llm without a working AI connection", async () => {
    await db.llmConnection.update({ where: { userId }, data: { status: "ERROR" } });
    await expect(startSuggestions(userId, startDeps(fakeBoss().boss))).resolves.toEqual({
      state: "no_llm",
    });
  });

  it("answers too_few below 4 open notes, without a job", async () => {
    await note("Uma");
    const { boss, sent } = fakeBoss();
    await expect(startSuggestions(userId, startDeps(boss))).resolves.toEqual({ state: "too_few" });
    expect(sent).toEqual([]);
  });

  it("queues one job with a new batch id", async () => {
    await fourNotes();
    const { boss, sent } = fakeBoss();
    await expect(startSuggestions(userId, startDeps(boss))).resolves.toEqual({
      state: "queued",
      batchId: BATCH,
    });
    expect(sent).toEqual([{ name: "suggest-boards", data: { userId, batchId: BATCH } }]);
  });

  it("follows a job that is already running", async () => {
    await fourNotes();
    const other = "0193c0de-0000-7000-8000-0000000000dd";
    const { boss, sent } = fakeBoss([
      { state: "active", createdOn: NOW, data: { userId, batchId: other } },
    ]);
    await expect(startSuggestions(userId, startDeps(boss))).resolves.toEqual({
      state: "queued",
      batchId: other,
    });
    expect(sent).toEqual([]);
  });

  it("reuses a batch under 24 h with pending cards and no new note", async () => {
    await fourNotes();
    const old = "0193c0de-0000-7000-8000-0000000000ee";
    await saveBatch(old, ["Renovação Northwind", "Fischer Design"]);
    await db.boardSuggestion.updateMany({
      where: { name: "Fischer Design" },
      data: { status: "DISMISSED" },
    });
    await db.note.updateMany({ data: { createdAt: hoursAgo(30) } });
    const { boss, sent } = fakeBoss();
    const result = await startSuggestions(userId, startDeps(boss));
    expect(result).toMatchObject({ state: "ready", batchId: old });
    expect(result.state === "ready" && result.cards).toEqual([
      {
        id: expect.any(String),
        name: "Renovação Northwind",
        position: 1,
        reason: "Sobre Renovação Northwind: 2 post-its",
      },
    ]);
    expect(sent).toEqual([]);
  });

  it("doesn't reuse after a new note, after 24 h, or with no pending card", async () => {
    await fourNotes();
    await saveBatch("0193c0de-0000-7000-8000-0000000000f1", ["Renovação Northwind"]);
    // A note arrived after the batch (created an hour ago).
    await db.note.updateMany({ data: { createdAt: NOW } });
    expect(await startSuggestions(userId, startDeps(fakeBoss().boss))).toMatchObject({
      state: "queued",
    });

    await db.note.updateMany({ data: { createdAt: hoursAgo(30) } });
    expect(
      await startSuggestions(
        userId,
        startDeps(fakeBoss().boss, new Date(NOW.getTime() + 24 * 3600_000)),
      ),
    ).toMatchObject({
      state: "queued",
    });

    await db.boardSuggestion.updateMany({ data: { status: "ACCEPTED" } });
    expect(await startSuggestions(userId, startDeps(fakeBoss().boss))).toMatchObject({
      state: "queued",
    });
  });

  it("allows 10 requests per local day; yesterday's don't count (D205)", async () => {
    await fourNotes();
    // São Paulo midnight of 14 Dec is 03:00 UTC.
    const today = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        state: i % 2 ? "completed" : "failed",
        createdOn: new Date(`2026-12-14T0${3 + (i % 6)}:30:00Z`),
        data: { userId, batchId: `0193c0de-0000-7000-8000-00000000010${i}` },
      }));
    const yesterday = {
      state: "completed",
      createdOn: new Date("2026-12-14T02:30:00Z"),
      data: { userId, batchId: "x" },
    };
    expect(
      await startSuggestions(userId, startDeps(fakeBoss([...today(9), yesterday]).boss)),
    ).toMatchObject({
      state: "queued",
    });
    expect(await startSuggestions(userId, startDeps(fakeBoss(today(10)).boss))).toEqual({
      state: "limit",
    });
  });
});

describe("readSuggestionBatch and markSuggestionsShown (req. 16, 23)", () => {
  it("reports running, failed, ready with cards, or ready and empty", async () => {
    const live = { userId, batchId: BATCH };
    expect(
      await readSuggestionBatch(
        userId,
        BATCH,
        startDeps(fakeBoss([{ state: "active", createdOn: NOW, data: live }]).boss),
      ),
    ).toEqual({ state: "running" });
    expect(
      await readSuggestionBatch(
        userId,
        BATCH,
        startDeps(fakeBoss([{ state: "failed", createdOn: NOW, data: live }]).boss),
      ),
    ).toEqual({ state: "failed" });
    expect(
      await readSuggestionBatch(
        userId,
        BATCH,
        startDeps(fakeBoss([{ state: "completed", createdOn: NOW, data: live }]).boss),
      ),
    ).toEqual({ state: "ready", cards: [] });
    expect(await readSuggestionBatch(userId, BATCH, startDeps(fakeBoss().boss))).toEqual({
      state: "failed",
    });
    await saveBatch(BATCH, ["Renovação Northwind"]);
    expect(await readSuggestionBatch(userId, BATCH, startDeps(fakeBoss().boss))).toMatchObject({
      state: "ready",
      cards: [{ name: "Renovação Northwind", position: 1 }],
    });
  });

  it("never shows another user's batch", async () => {
    await saveBatch(BATCH, ["Renovação Northwind"]);
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    expect(await readSuggestionBatch(other, BATCH, startDeps(fakeBoss().boss))).toEqual({
      state: "failed",
    });
  });

  it("stamps shownAt once, and only for the owner", async () => {
    await saveBatch(BATCH, ["A", "B"]);
    const ids = (await db.boardSuggestion.findMany({ select: { id: true } })).map((s) => s.id);
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    expect(await markSuggestionsShown(db, other, ids, NOW)).toBe(0);
    expect(await markSuggestionsShown(db, userId, ids, hoursAgo(2))).toBe(2);
    expect(await markSuggestionsShown(db, userId, ids, NOW)).toBe(0);
    const shown = await db.boardSuggestion.findMany({ select: { shownAt: true } });
    expect(shown.every((s) => s.shownAt?.getTime() === hoursAgo(2).getTime())).toBe(true);
  });
});

describe("expireShownSuggestions (req. 24, D208)", () => {
  it("expires pending cards shown 7 days ago or more; newer, unshown and answered ones stay", async () => {
    await saveBatch(BATCH, ["Sete dias", "Seis dias", "Nunca vista"]);
    const other = "0193c0de-0000-7000-8000-0000000000f2";
    await saveBatch(other, ["Aceita há tempo"]);
    const day = 24 * 60 * 60_000;
    const shown = (name: string, at: Date, status?: "ACCEPTED") =>
      db.boardSuggestion.updateMany({
        where: { name },
        data: { shownAt: at, ...(status ? { status } : {}) },
      });
    await shown("Sete dias", new Date(NOW.getTime() - 7 * day));
    await shown("Seis dias", new Date(NOW.getTime() - 6 * day));
    await shown("Aceita há tempo", new Date(NOW.getTime() - 30 * day), "ACCEPTED");

    expect(await expireShownSuggestions(db, NOW)).toBe(1);
    const states = Object.fromEntries(
      (await db.boardSuggestion.findMany({ select: { name: true, status: true } })).map((s) => [
        s.name,
        s.status,
      ]),
    );
    expect(states).toEqual({
      "Sete dias": "EXPIRED",
      "Seis dias": "PENDING",
      "Nunca vista": "PENDING",
      "Aceita há tempo": "ACCEPTED",
    });
  });
});

describe("answering: Criar, Agora não, Desfazer (req. 19–21, D185, D186, D201)", () => {
  async function pending() {
    const [a, b, c] = await fourNotes();
    const suggestion = await db.boardSuggestion.create({
      data: {
        userId,
        batchId: BATCH,
        position: 1,
        name: "Renovação Northwind",
        goal: "Acompanhar a renovação do contrato da Northwind",
        about: "Proposta para o Tomás",
        noteCount: 3,
        promptVersion: "board-suggest.v1",
        createdAt: hoursAgo(1),
        notes: { create: [a, b, c].map((threadId) => ({ threadId })) },
      },
    });
    return { suggestion, threads: [a, b, c] };
  }

  function acceptDeps(now = NOW) {
    const queued: { userId: string; boardId: string }[] = [];
    const deps: AcceptDeps = {
      db,
      now: () => now,
      queueBuild: async (owner, boardId) => queued.push({ userId: owner, boardId }),
    };
    return { deps, queued };
  }

  it("Criar makes the board with its name, pins the threads and queues the build", async () => {
    const { suggestion, threads } = await pending();
    const { deps, queued } = acceptDeps();
    const result = await acceptSuggestion(userId, suggestion.id, deps);
    expect(result).toEqual({ ok: true, boardId: expect.any(String), name: "Renovação Northwind" });
    const boardId = result.ok ? result.boardId : "";
    expect(await db.customBoard.findUniqueOrThrow({ where: { id: boardId } })).toMatchObject({
      userId,
      name: "Renovação Northwind",
      goal: "Acompanhar a renovação do contrato da Northwind",
      source: "SUGGESTED",
      suggestionId: suggestion.id,
      buildState: "BUILDING",
    });
    const pins = await db.customBoardPin.findMany({ where: { boardId } });
    expect(pins.map((p) => p.threadId).sort()).toEqual([...threads].sort());
    expect(pins.every((p) => p.score === 1 && p.promptVersion === "suggestion")).toBe(true);
    expect(
      await db.boardSuggestion.findUniqueOrThrow({ where: { id: suggestion.id } }),
    ).toMatchObject({
      status: "ACCEPTED",
      answeredAt: NOW,
      boardId,
    });
    expect(queued).toEqual([{ userId, boardId }]);
  });

  it("answers only the owner's pending suggestions, once", async () => {
    const { suggestion } = await pending();
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    const { deps, queued } = acceptDeps();
    expect(await acceptSuggestion(other, suggestion.id, deps)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await dismissSuggestion(db, other, suggestion.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await acceptSuggestion(userId, suggestion.id, deps)).toMatchObject({ ok: true });
    expect(await acceptSuggestion(userId, suggestion.id, deps)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await dismissSuggestion(db, userId, suggestion.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await db.customBoard.count()).toBe(1);
    expect(queued).toHaveLength(1);
  });

  it("Agora não dismisses with answeredAt and has no undo", async () => {
    const { suggestion } = await pending();
    expect(await dismissSuggestion(db, userId, suggestion.id, NOW)).toEqual({ ok: true });
    expect(
      await db.boardSuggestion.findUniqueOrThrow({ where: { id: suggestion.id } }),
    ).toMatchObject({
      status: "DISMISSED",
      answeredAt: NOW,
      undoneAt: null,
    });
    expect(await undoSuggestion(db, userId, suggestion.id, NOW)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("Desfazer deletes the board and counts as Agora não; threads and notes stay", async () => {
    const { suggestion, threads } = await pending();
    const accepted = await acceptSuggestion(userId, suggestion.id, acceptDeps().deps);
    const later = new Date(NOW.getTime() + 9 * 60_000);
    expect(await undoSuggestion(db, userId, suggestion.id, later)).toEqual({ ok: true });
    expect(await db.customBoard.count({ where: { id: accepted.ok ? accepted.boardId : "" } })).toBe(
      0,
    );
    expect(await db.customBoardPin.count()).toBe(0);
    expect(
      await db.boardSuggestion.findUniqueOrThrow({ where: { id: suggestion.id } }),
    ).toMatchObject({
      status: "DISMISSED",
      answeredAt: NOW,
      undoneAt: later,
      boardId: null,
    });
    expect(await db.thread.count({ where: { id: { in: threads } } })).toBe(3);
    // Once only; and the name now counts as dismissed for 30 days (req. 22).
    expect(await undoSuggestion(db, userId, suggestion.id, later)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("Desfazer works for 10 minutes only, and only for the owner", async () => {
    const { suggestion } = await pending();
    await acceptSuggestion(userId, suggestion.id, acceptDeps().deps);
    const other = (await db.user.create({ data: { email: "outra@exemplo.com.br" } })).id;
    expect(await undoSuggestion(db, other, suggestion.id, NOW)).toEqual({
      ok: false,
      reason: "not_found",
    });
    const tooLate = new Date(NOW.getTime() + 10 * 60_000 + 1);
    expect(await undoSuggestion(db, userId, suggestion.id, tooLate)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await db.customBoard.count()).toBe(1);
  });
});

describe("Stats: suggestionTotals and recentSuggestions (req. 27–29, D189, D190, D214)", () => {
  const TZ = "America/Sao_Paulo";
  const RANGE = { from: "2026-12-08", to: "2026-12-14", bucket: "day" as const, days: 7 };
  let pos = 0;

  async function shown(
    name: string,
    shownAt: Date | null,
    data: {
      status?: "PENDING" | "ACCEPTED" | "DISMISSED" | "EXPIRED";
      undoneAt?: Date;
      boardId?: string;
      user?: string;
    } = {},
  ) {
    pos = (pos % 3) + 1;
    return db.boardSuggestion.create({
      data: {
        userId: data.user ?? userId,
        batchId: BATCH,
        position: pos,
        name,
        goal: `Acompanhar ${name} de perto`,
        about: `Sobre ${name}`,
        noteCount: 2,
        promptVersion: "board-suggest.v1",
        shownAt,
        status: data.status ?? "PENDING",
        undoneAt: data.undoneAt ?? null,
        boardId: data.boardId ?? null,
      },
    });
  }

  async function board(name: string, lastOpenedAt: Date | null) {
    return db.customBoard.create({
      data: {
        userId,
        name,
        goal: `Acompanhar ${name} de perto`,
        source: "SUGGESTED",
        lastOpenedAt,
      },
    });
  }

  it("counts the shown in the period by their local day, and the boards still in use", async () => {
    const opened = await board("Aberto", hoursAgo(24 * 3));
    const stale = await board("Esquecido", hoursAgo(24 * 8));
    await shown("Aceita aberta", hoursAgo(5), { status: "ACCEPTED", boardId: opened.id });
    await shown("Aceita parada", hoursAgo(6), { status: "ACCEPTED", boardId: stale.id });
    await shown("Desfeita", hoursAgo(7), { status: "ACCEPTED", undoneAt: hoursAgo(7) });
    await shown("Agora não", hoursAgo(8), { status: "DISMISSED" });
    await shown("Pendente", hoursAgo(9));
    await shown("Expirada", hoursAgo(10), { status: "EXPIRED" });
    // Never shown: counts nowhere (req. 25).
    await shown("Nunca vista", null, { status: "EXPIRED" });
    // 8 Dec 02:00 UTC is 7 Dec 23:00 in São Paulo: before the period.
    await shown("Ontem à noite", new Date("2026-12-08T02:00:00Z"), { status: "DISMISSED" });
    // 8 Dec 03:30 UTC is 8 Dec 00:30 in São Paulo: inside.
    await shown("Logo depois", new Date("2026-12-08T03:30:00Z"), { status: "DISMISSED" });
    // Someone else's.
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await shown("De outra pessoa", hoursAgo(3), { status: "ACCEPTED", user: other.id });

    await expect(suggestionTotals(db, userId, TZ, RANGE, NOW)).resolves.toEqual({
      accepted: 2,
      dismissed: 3,
      unanswered: 2,
      inUse: 1,
    });
    // A deleted board leaves the suggestion accepted, but not in use.
    await db.customBoard.delete({ where: { id: opened.id } });
    await expect(suggestionTotals(db, userId, TZ, RANGE, NOW)).resolves.toMatchObject({
      accepted: 2,
      inUse: 0,
    });
  });

  it("lists the last 5 shown, newest first, whatever the period, with their answers", async () => {
    await shown("Antiga", new Date("2026-11-01T12:00:00Z"), { status: "ACCEPTED" });
    await shown("Desfeita", hoursAgo(30), { status: "ACCEPTED", undoneAt: hoursAgo(30) });
    await shown("Pendente", hoursAgo(20));
    await shown("Nunca vista", null);
    await shown("Expirada", hoursAgo(40), { status: "EXPIRED" });
    await shown("Aceita", new Date("2026-12-14T02:30:00Z"), { status: "ACCEPTED" });
    await shown("Mais antiga", new Date("2026-10-01T12:00:00Z"), { status: "DISMISSED" });

    const recent = await recentSuggestions(db, userId, TZ);
    expect(recent.map((r) => [r.name, r.day, r.answer])).toEqual([
      // 14 Dec 02:30 UTC is 13 Dec in São Paulo.
      ["Aceita", "2026-12-13", "ACCEPTED"],
      ["Pendente", "2026-12-13", "UNANSWERED"],
      ["Desfeita", "2026-12-13", "DISMISSED"],
      ["Expirada", "2026-12-12", "UNANSWERED"],
      ["Antiga", "2026-11-01", "ACCEPTED"],
    ]);
    expect(recent[0].reason).toBe("Sobre Aceita: 2 post-its");
  });
});
