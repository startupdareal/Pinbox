import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteStatus, SkipReason } from "@/generated/prisma/client";
import { fixedText, runDailySummary, type DailySummaryDeps } from "@/server/analysis/daily-summary";
import { createFakeAdapter, type FakeReply } from "@/server/llm/adapters/fake";
import { LlmError } from "@/server/llm/errors";
import { generateJson } from "@/server/llm/gateway";
import { LlmNotConnectedError } from "@/server/llm/user-llm";
import { createLogger } from "@/server/log";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
// 10 Dec 2026, 08:00 in São Paulo.
const NOW = new Date("2026-12-10T11:00:00Z");
const FIRST_SYNC = new Date("2026-12-09T09:00:00Z");
const PARAGRAPH = "Ana espera sua confirmação da reunião de sexta e o contrato vence dia 14.";
let userId: string;
let lines: string[];
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  lines = [];
  const user = await db.user.create({
    data: { email: "voce@exemplo.com.br", settings: { create: {} } },
  });
  userId = user.id;
  await db.googleAccount.create({
    data: {
      userId,
      googleSub: "g-1",
      email: "voce@exemplo.com.br",
      scope: "openid https://www.googleapis.com/auth/gmail.readonly",
      firstSyncCompletedAt: FIRST_SYNC,
    },
  });
});
afterAll(() => db.$disconnect());

async function note(
  category: NoteCategory,
  lastInboundAt: string,
  opts: { skipReason?: SkipReason; status?: NoteStatus; title?: string; dueDate?: string } = {},
) {
  const at = new Date(lastInboundAt);
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
      lastInboundAt: at,
    },
  });
  await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: category,
      category,
      skipReason: opts.skipReason ?? null,
      status: opts.status ?? "OPEN",
      title: opts.title ?? `Nota ${seq}`,
      summary: `Resumo ${seq}`,
      dueDate: opts.dueDate ? new Date(`${opts.dueDate}T00:00:00Z`) : null,
      sortAt: at,
    },
  });
}

function deps(replies: FakeReply[] = [JSON.stringify({ summary: PARAGRAPH })], connected = true) {
  const adapter = createFakeAdapter(replies);
  const log = createLogger({ level: "debug", sink: (line) => void lines.push(line) });
  const d: DailySummaryDeps = {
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

const summaries = () => db.dailySummary.findMany({ orderBy: { periodEnd: "asc" } });

describe("daily summary (PRD req. 22–23, D15)", () => {
  it("writes one paragraph about what arrived since the first sync, with the counts", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z", { title: "Ana pede confirmação" });
    await note("DEADLINE", "2026-12-10T09:00:00Z", {
      title: "Contrato vence",
      dueDate: "2026-12-14",
    });
    await note("NEEDS_ACTION", "2026-12-01T10:00:00Z"); // before the first sync: on the board, not new
    await note("SKIPPED", "2026-12-09T20:00:00Z", { skipReason: "NEWSLETTER" });
    await note("SKIPPED", "2026-12-09T21:00:00Z", { skipReason: "RECEIPT" });
    await note("GOOD_TO_KNOW", "2026-12-09T22:00:00Z", { status: "DONE" }); // finished: not counted

    const { deps: d, adapter } = deps();
    await expect(runDailySummary(userId, d)).resolves.toEqual({
      status: "written",
      usedLlm: true,
      onBoard: 3,
      skipped: 2,
    });

    const request = adapter.calls[0].request;
    expect(request.schemaName).toBe("daily_summary");
    expect(request.system).toContain("in Brazilian Portuguese (pt-BR)");
    expect(request.prompt).toContain("Today is 2026-12-10 (Thursday).");
    expect(request.prompt).toContain("since 2026-12-09 06:00 (America/Sao_Paulo)");
    // Newest first; only the two that arrived in the period.
    expect(request.prompt).toContain(
      "- deadline | Contrato vence | Resumo 2 | due 2026-12-14\n- needs_reply | Ana pede confirmação | Resumo 1",
    );
    expect(request.prompt).not.toContain("needs_action");
    expect(request.prompt).toContain("Skipped in the same period: 2 (1 newsletter, 1 receipt)");
    expect(request.prompt).toContain("(3 notes are on the board in total)");
    expect(request.prompt).toContain("past their follow-up date: 0");

    expect(await summaries()).toEqual([
      expect.objectContaining({
        userId,
        date: new Date("2026-12-10T00:00:00Z"),
        periodStart: FIRST_SYNC,
        periodEnd: NOW,
        text: PARAGRAPH,
        onBoardCount: 3,
        skippedCount: 2,
        promptVersion: "daily-summary.v2",
      }),
    ]);
  });

  it("starts the next summary where the last one ended", async () => {
    await db.dailySummary.create({
      data: {
        userId,
        date: new Date("2026-12-09T00:00:00Z"),
        periodStart: FIRST_SYNC,
        periodEnd: new Date("2026-12-09T11:00:00Z"),
        text: "Ontem.",
        onBoardCount: 0,
        skippedCount: 0,
      },
    });
    await note("NEEDS_REPLY", "2026-12-09T10:00:00Z", { title: "Já resumida" });
    await note("NEEDS_REPLY", "2026-12-09T12:00:00Z", { title: "Nova" });
    const { deps: d, adapter } = deps();
    await runDailySummary(userId, d);
    expect(adapter.calls[0].request.prompt).toContain("| Nova |");
    expect(adapter.calls[0].request.prompt).not.toContain("Já resumida");
    expect((await summaries())[1].periodStart).toEqual(new Date("2026-12-09T11:00:00Z"));
  });

  it("says nothing arrived in one sentence, without calling the LLM (D15)", async () => {
    const { deps: d, adapter } = deps();
    await expect(runDailySummary(userId, d)).resolves.toMatchObject({ usedLlm: false });
    expect(adapter.calls).toHaveLength(0);
    expect((await summaries())[0]).toMatchObject({
      text: "Nada novo chegou desde o último resumo.",
      promptVersion: null,
    });
  });

  it("doesn't call the LLM when only skipped mail arrived", async () => {
    await note("SKIPPED", "2026-12-09T20:00:00Z", { skipReason: "PROMOTION" });
    const { deps: d, adapter } = deps();
    await runDailySummary(userId, d);
    expect(adapter.calls).toHaveLength(0);
    expect((await summaries())[0].text).toBe(fixedText.PT_BR.onlySkipped(1));
  });

  it("writes in the AI language from Settings, with or without the LLM", async () => {
    await db.settings.update({ where: { userId }, data: { aiLanguage: "EN" } });
    await runDailySummary(userId, deps().deps);
    expect((await summaries())[0].text).toBe("Nothing new arrived since the last summary.");
  });

  it("saves the counts as a sentence when the answers are invalid twice", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z");
    await note("SKIPPED", "2026-12-09T20:00:00Z", { skipReason: "RECEIPT" });
    const { deps: d } = deps(["no", JSON.stringify({ summary: "x".repeat(401) })]);
    await runDailySummary(userId, d);
    expect((await summaries())[0]).toMatchObject({
      text: "Desde o último resumo, 1 conversa chegou ao seu quadro e 1 e-mail foi ignorado.",
      promptVersion: null,
    });
  });

  it("writes nothing without a working AI connection (the board shows D2)", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z");
    await expect(runDailySummary(userId, deps(undefined, false).deps)).resolves.toEqual({
      status: "skipped",
      reason: "no_llm",
    });
    expect(await summaries()).toEqual([]);
  });

  it("throws on a temporary LLM failure, for the queue to retry", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z");
    const { deps: d } = deps([new LlmError("UNREACHABLE", "down")]);
    await expect(runDailySummary(userId, d)).rejects.toMatchObject({ kind: "UNREACHABLE" });
    expect(await summaries()).toEqual([]);
  });

  it("writes at most one per local day", async () => {
    await runDailySummary(userId, deps().deps);
    await expect(runDailySummary(userId, deps().deps)).resolves.toEqual({
      status: "skipped",
      reason: "already_done",
    });
    expect(await summaries()).toHaveLength(1);
  });

  it("waits for the first sync", async () => {
    await db.googleAccount.update({ where: { userId }, data: { firstSyncCompletedAt: null } });
    await expect(runDailySummary(userId, deps().deps)).resolves.toEqual({
      status: "skipped",
      reason: "first_sync_pending",
    });
  });

  it("logs counts only", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z", { title: "Ana pede confirmação" });
    await runDailySummary(userId, deps().deps);
    const all = lines.join("\n");
    expect(all).toContain("daily summary written");
    expect(all).not.toMatch(/Ana pede|Resumo 1|reunião de sexta/);
  });
});

describe("Hora de cobrar in the summary (PRD 0005 req. 29)", () => {
  /** An Aguardando post-it whose follow-up date is `dueAt`. */
  async function awaiting(dueAt: string, title: string, outcome: "OPEN" | "BOUNCED" = "OPEN") {
    const sent = new Date("2026-12-01T13:00:00Z");
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: `t${++seq}`,
        subject: "Assunto",
        messageCount: 1,
        firstMessageAt: sent,
        lastMessageAt: sent,
      },
    });
    const n = await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title,
        summary: "Resumo",
        sortAt: sent,
      },
    });
    await db.followUp.create({
      data: {
        userId,
        noteId: n.id,
        threadId: thread.id,
        sentAt: sent,
        waitFor: "a proposta",
        recipientEmail: "tomas@northwind.example",
        recipientName: "Tomás Ibarra",
        dueAt: new Date(dueAt),
        outcome,
        bouncedAt: outcome === "BOUNCED" ? sent : null,
      },
    });
  }

  it("passes the count only, never names, and counts only due ones on the board", async () => {
    await note("NEEDS_REPLY", "2026-12-09T15:00:00Z", { title: "Ana pede confirmação" });
    await awaiting("2026-12-04T13:00:00Z", "Proposta para Tomás");
    await awaiting("2026-12-08T13:00:00Z", "Orçamento da gráfica");
    await awaiting("2026-12-14T13:00:00Z", "Ainda no prazo");
    await awaiting("2026-12-04T13:00:00Z", "Voltou", "BOUNCED");
    const { deps: d, adapter } = deps();
    await expect(runDailySummary(userId, d)).resolves.toMatchObject({ onBoard: 3 });
    const { prompt, system } = adapter.calls[0].request;
    expect(prompt).toContain("Emails the user sent that are past their follow-up date: 2");
    expect(system).toContain("Never name them");
    for (const text of ["Proposta para Tomás", "Orçamento", "Tomás Ibarra", "a proposta"]) {
      expect(prompt).not.toContain(text);
    }
  });

  it("adds the fixed sentence when nothing else arrived, without the LLM", async () => {
    await awaiting("2026-12-04T13:00:00Z", "Proposta");
    await awaiting("2026-12-08T13:00:00Z", "Orçamento");
    const { deps: d, adapter } = deps();
    await runDailySummary(userId, d);
    expect(adapter.calls).toHaveLength(0);
    expect((await summaries())[0].text).toBe(
      "Nada novo chegou desde o último resumo. E 2 pessoas ainda não responderam você.",
    );
  });

  it("leaves them out when the switch is off", async () => {
    await db.settings.update({ where: { userId }, data: { showAwaitingReply: false } });
    await awaiting("2026-12-04T13:00:00Z", "Proposta");
    await runDailySummary(userId, deps().deps);
    expect((await summaries())[0]).toMatchObject({
      text: "Nada novo chegou desde o último resumo.",
      onBoardCount: 0,
    });
  });
});
