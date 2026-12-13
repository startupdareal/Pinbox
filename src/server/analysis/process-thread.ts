import { cardChars } from "../notes/chars";
import { dayToDate, ledgerUpdate } from "../notes/time-entries";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { syncThreadEvents, threadEventDrafts, type EventDraft } from "../calendar/events";
import { applyLlmCompanies } from "../contacts/extract";
import { analysisCutoff, savedReadWindowDays } from "./window";
import { GoogleReconnectRequired } from "../auth/google-tokens";
import { getDb } from "../db";
import { cleanMessage } from "../gmail/clean";
import { createGmailClient, GmailApiError, type GmailClient } from "../gmail/client";
import { removeThread, saveThread, threadHistoryId, visibleMessages } from "../gmail/save-thread";
import { LlmError } from "../llm/errors";
import { generateForUser, LlmNotConnectedError } from "../llm/user-llm";
import { log as rootLog, type Logger } from "../log";
import { boardCategory, statusAfterAnalysis, switchesFrom } from "./board-category";
import { buildClassifyPrompt } from "./classify-prompt";
import { cycleFacts, openCycle, type CycleFacts } from "../awaiting/cycle";
import { awaitingCandidate } from "../awaiting/prefilter";
import { DEFAULT_FOLLOW_UP_DAYS, isFollowUpDays } from "@/lib/awaiting";
import { isReadWindowDays } from "@/lib/read-window";
import {
  actionKindToDb,
  analysisSchema,
  categoryToDb,
  normalizeAnalysis,
  skipReasonToDb,
  type NormalizedAnalysis,
} from "./thread-analysis";

// The process-thread job (PRD req. 15–21, task 5.3): analyze one thread and write its note.
//
//   1. Fetch the thread in full from Gmail. Bodies stay in memory for this call only:
//      never saved, never logged (PRD §7). Saving its metadata again also fills in the
//      attachment names the headers-only sync couldn't see (4.4).
//   2. Clean the bodies and build the classify-thread prompt (5.2).
//   3. Ask the user's LLM for a thread_analysis answer (5.1). The gateway retries an
//      invalid answer once; two invalid answers give the gray fallback note (req. 19).
//   4. Place the note with the Settings switches and the user's feedback (D13), and save
//      it with the prompt version, provider and model.
//   5. Save the thread's Agenda events (PRD 0002 req. 41–44): the extracted ones and the
//      due-date deadline, none for a skipped thread (D48). A failed analysis leaves the
//      thread's events as they were.
//   6. Add the analysis's share of time saved to the note's ledger (PRD 0004 req. 2,
//      D71–D74): only the messages no earlier entry covered, counts and a date only.
//   7. An `awaiting_reply` answer (PRD 0005 req. 8) opens the note's cycle (D99) and
//      reopens the note; it writes no time entry but still moves `coveredUntil` (req. 10).
//
// Without a working LLM the thread stays PENDING and nothing is retried here: 5.4 queues
// pending threads when a connection is saved or recovers. Temporary LLM or Gmail failures
// throw, and pg-boss retries the job (jobs.processThread.defaults).

/** Enough for the longest valid answer (a 50-message timeline) in any language. */
const MAX_OUTPUT_TOKENS = 4_000;

export type ProcessThreadDeps = {
  db: Pick<
    PrismaClient,
    | "thread"
    | "note"
    | "settings"
    | "googleAccount"
    | "llmConnection"
    | "contact"
    | "followUp"
    | "$transaction"
  >;
  gmail: (userId: string) => Pick<GmailClient, "getThread">;
  generate: typeof generateForUser;
  now: () => Date;
  log: Logger;
};

function defaultDeps(): ProcessThreadDeps {
  return {
    db: getDb(),
    gmail: (userId) => createGmailClient(userId),
    generate: generateForUser,
    now: () => new Date(),
    log: rootLog.child({ job: "process-thread" }),
  };
}

export type ProcessThreadResult =
  | { status: "done"; category: string; reopened: boolean }
  | { status: "fallback" }
  | {
      status: "skipped";
      reason:
        | "not_found"
        | "not_pending"
        | "up_to_date"
        | "removed"
        | "not_needed"
        | "no_llm"
        | "needs_reconnect"
        | "too_old";
    };

/** The fields every note stores, from an analysis or the fallback. */
type NoteContent = Omit<
  Prisma.NoteUncheckedCreateInput,
  | "id"
  | "userId"
  | "threadId"
  | "status"
  | "statusChangedAt"
  | "override"
  | "createdAt"
  | "updatedAt"
>;

/** "2026-12-14" → a Date for a @db.Date column. */
const dateOnly = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);

export async function runProcessThread(
  userId: string,
  threadId: string,
  deps: ProcessThreadDeps = defaultDeps(),
): Promise<ProcessThreadResult> {
  const log = deps.log.child({ userId, threadId });
  const thread = await deps.db.thread.findFirst({
    where: { id: threadId, userId },
    select: {
      gmailThreadId: true,
      subject: true,
      analysisState: true,
      analyzedHistoryId: true,
      lastMessageAt: true,
      note: {
        select: {
          id: true,
          category: true,
          title: true,
          summary: true,
          status: true,
          statusChangedAt: true,
          override: true,
          coveredUntil: true,
        },
      },
    },
  });
  if (!thread) return { status: "skipped", reason: "not_found" };
  if (thread.analysisState !== "PENDING") return { status: "skipped", reason: "not_pending" };
  // Outside the saved reading window (PRD 0002 req. 9): wait, without a Gmail fetch or an
  // AI call. Checked here, not only when queued, so narrowing the window stops queued work.
  const days = await savedReadWindowDays(deps.db, userId);
  if (thread.lastMessageAt < analysisCutoff(deps.now(), days)) {
    return { status: "skipped", reason: "too_old" };
  }

  const [account, settings, connection] = await Promise.all([
    deps.db.googleAccount.findUnique({ where: { userId }, select: { email: true, status: true } }),
    deps.db.settings.findUnique({ where: { userId } }),
    deps.db.llmConnection.findUnique({ where: { userId }, select: { status: true } }),
  ]);
  if (!account || account.status !== "ACTIVE") {
    return { status: "skipped", reason: "needs_reconnect" };
  }
  // 5.4: without a working connection, don't spend Gmail quota on a fetch nobody reads.
  if (connection?.status !== "CONNECTED") return { status: "skipped", reason: "no_llm" };

  // 1. The thread as it is now, bodies included.
  let full;
  try {
    full = await deps.gmail(userId).getThread(thread.gmailThreadId, { format: "full" });
  } catch (error) {
    if (error instanceof GmailApiError && error.kind === "NOT_FOUND") {
      await removeThread(deps.db, userId, thread.gmailThreadId); // D20
      return { status: "skipped", reason: "removed" };
    }
    if (error instanceof GoogleReconnectRequired) {
      return { status: "skipped", reason: "needs_reconnect" };
    }
    throw error;
  }
  const historyId = threadHistoryId(full);
  if (
    thread.analyzedHistoryId !== null &&
    historyId !== null &&
    thread.analyzedHistoryId >= historyId
  ) {
    return { status: "skipped", reason: "up_to_date" };
  }
  const saved = await saveThread(deps.db, userId, account.email, full, {
    hasParts: true,
    now: deps.now(),
  });
  if (!saved.saved) {
    await removeThread(deps.db, userId, thread.gmailThreadId); // nothing visible left (D20)
    return { status: "skipped", reason: "removed" };
  }
  const meta = await deps.db.thread.findUniqueOrThrow({
    where: { id: threadId },
    select: { subject: true, lastMessageAt: true, lastInboundAt: true, analysisState: true },
  });
  if (meta.analysisState === "NOT_NEEDED") return { status: "skipped", reason: "not_needed" };

  // 2–3. Ask the LLM.
  const parsed = visibleMessages(full, account.email);
  // PRD 0005 req. 7–8: `awaiting_reply` is offered only when the pre-filter lets it in.
  const awaitingAllowed = awaitingCandidate(
    parsed,
    {
      showAwaitingReply: settings?.showAwaitingReply ?? true,
      readWindowDays:
        settings && isReadWindowDays(settings.readWindowDays) ? settings.readWindowDays : days,
    },
    account.email,
    deps.now(),
  ).candidate;
  const messages = parsed.map(cleanMessage);
  // The whole cleaned conversation, before the budget cuts it (PRD 0002 req. 28).
  const threadChars = messages.reduce((sum, message) => sum + message.fullChars, 0);
  const prompt = buildClassifyPrompt({
    subject: meta.subject,
    messages,
    userEmail: account.email,
    aiLanguage: settings?.aiLanguage ?? "PT_BR",
    timeZone: settings?.timeZone ?? "America/Sao_Paulo",
    now: deps.now(),
    awaitingAllowed,
  });
  await deps.db.thread.update({
    where: { id: threadId },
    data: { analysisAttempts: { increment: 1 } },
  });

  let content: NoteContent;
  let analysisState: "DONE" | "FAILED";
  let companies: { email: string; company: string }[] = [];
  let events: EventDraft[] | null = null;
  let awaiting: {
    facts: CycleFacts;
    waitFor: string;
    recipient: NormalizedAnalysis["recipient"];
  } | null = null;
  let placement;
  try {
    const result = await deps.generate(userId, {
      // Without the pre-filter's yes, `awaiting_reply` isn't in the schema: an answer with it
      // is invalid and retried like any other (PRD 0005 req. 8).
      schema: analysisSchema(awaitingAllowed),
      schemaName: "thread_analysis",
      purpose: "CLASSIFY",
      threadId,
      system: prompt.system,
      prompt: prompt.prompt,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
    const analysis = normalizeAnalysis(result.data);
    companies = analysis.companies ?? [];
    const llm = {
      category: categoryToDb[analysis.category],
      skipReason: analysis.skip_reason ? skipReasonToDb[analysis.skip_reason] : null,
    };
    placement = boardCategory(llm, switchesFrom(settings), thread.note?.override);
    content = noteFromAnalysis(analysis, llm, placement, {
      promptVersion: prompt.id,
      llmProvider: result.provider,
      llmModel: result.model,
      sortAt: meta.lastMessageAt,
    });
    content.threadChars = threadChars;
    content.cardChars = cardChars(content);
    const title = analysis.title;
    events = threadEventDrafts({
      skipped: llm.category === "SKIPPED",
      events: analysis.events,
      note: { title, dueDate: dateOnly(analysis.due_date) },
      timeZone: settings?.timeZone ?? "America/Sao_Paulo",
    });
    if (llm.category === "AWAITING_REPLY" && analysis.wait_for) {
      const facts = cycleFacts(parsed, account.email);
      if (facts) awaiting = { facts, waitFor: analysis.wait_for, recipient: analysis.recipient };
    }
    analysisState = "DONE";
  } catch (error) {
    if (error instanceof LlmNotConnectedError) {
      log.info("thread waits for an LLM connection");
      return { status: "skipped", reason: "no_llm" };
    }
    if (error instanceof LlmError && error.breaksConnection) {
      // generateForUser marked the connection "Erro"; 5.4 queues the thread again later.
      log.warn("thread waits: the LLM connection is broken", { kind: error.kind });
      return { status: "skipped", reason: "no_llm" };
    }
    if (!(error instanceof LlmError && error.kind === "INVALID_OUTPUT")) throw error;
    // Two invalid answers (PRD req. 19): the gray note with the subject.
    log.warn("thread analysis failed: invalid answers", { promptVersion: prompt.id });
    placement = { category: "GOOD_TO_KNOW" as const, skipReason: null };
    content = {
      llmCategory: "GOOD_TO_KNOW",
      llmSkipReason: null,
      category: "GOOD_TO_KNOW",
      skipReason: null,
      actionKind: null,
      title: (meta.subject || "(sem assunto)").slice(0, 120),
      summary: FALLBACK_SUMMARY,
      task: null,
      dueDate: null,
      output: undefined,
      promptVersion: prompt.id,
      llmProvider: null,
      llmModel: null,
      sortAt: meta.lastMessageAt,
      // A failed analysis saved no reading (PRD 0002 req. 34).
      threadChars: 0,
    };
    content.cardChars = cardChars(content);
    analysisState = "FAILED";
  }

  // 4. Save the note; mark the thread analyzed at the version we read.
  const now = deps.now();
  // PRD 0005 req. 18, D102: the reply to an Aguardando post-it that gives no board category
  // keeps the post-it as it was, closed as "Respondido". A board category takes over.
  let answered = false;
  if (
    analysisState === "DONE" &&
    !awaiting &&
    placement.category === "SKIPPED" &&
    thread.note?.category === "AWAITING_REPLY" &&
    thread.note.status === "OPEN"
  ) {
    const last = await deps.db.followUp.findFirst({
      where: { noteId: thread.note.id },
      orderBy: { sentAt: "desc" },
      select: { outcome: true },
    });
    if (last?.outcome === "ANSWERED") {
      answered = true;
      content = {
        ...content,
        category: "AWAITING_REPLY",
        skipReason: null,
        title: thread.note.title,
        summary: thread.note.summary,
      };
      content.cardChars = cardChars(content);
      placement = { category: "AWAITING_REPLY" as const, skipReason: null };
    }
  }
  // An email of the user's waiting for a reply is open, whatever the note was before
  // (Concluído, or a Precisa responder note D106 kept), except a rejected one (D41).
  const status = answered
    ? { status: "DONE" as const, reopened: false }
    : awaiting && thread.note?.status !== "REJECTED"
      ? { status: "OPEN" as const, reopened: !!thread.note && thread.note.status !== "OPEN" }
      : statusAfterAnalysis(thread.note, meta.lastInboundAt);
  if (awaiting && status.status !== "OPEN") awaiting = null;
  // 6. What this analysis adds to the ledger: new messages only (D72–D74).
  const ledger = ledgerUpdate({
    messages,
    coveredUntil: thread.note?.coveredUntil ?? null,
    cardChars: content.cardChars ?? 0,
    timeZone: settings?.timeZone ?? "America/Sao_Paulo",
    failed: analysisState === "FAILED",
  });
  await deps.db.$transaction(async (tx) => {
    const statusFields = {
      status: status.status,
      ...(status.reopened || answered ? { statusChangedAt: now } : {}),
    };
    const note = await tx.note.upsert({
      where: { threadId },
      create: {
        userId,
        threadId,
        ...content,
        output: content.output ?? undefined,
        ...statusFields,
        coveredUntil: ledger.coveredUntil,
      },
      // The fallback clears an earlier answer: `output: null` marks it (schema).
      update: {
        ...content,
        output: content.output ?? Prisma.DbNull,
        ...statusFields,
        coveredUntil: ledger.coveredUntil,
      },
      select: { id: true },
    });
    // PRD 0005 req. 10: an Aguardando analysis saves the user no reading.
    if (ledger.entry && !awaiting) {
      if (ledger.replaceNoTimeData) {
        await tx.timeSavedEntry.deleteMany({ where: { noteId: note.id, noTimeData: true } });
      }
      await tx.timeSavedEntry.create({
        data: {
          userId,
          noteId: note.id,
          day: dayToDate(ledger.entry.day),
          newChars: ledger.entry.newChars,
          cardChars: ledger.entry.cardChars,
          noTimeData: ledger.entry.noTimeData,
        },
      });
    }
    if (events) await syncThreadEvents(tx, { userId, threadId, noteId: note.id }, events);
    if (awaiting) {
      const days = settings?.followUpAfterBusinessDays ?? DEFAULT_FOLLOW_UP_DAYS;
      await openCycle(tx, {
        userId,
        noteId: note.id,
        threadId,
        facts: awaiting.facts,
        waitFor: awaiting.waitFor,
        recipient: awaiting.recipient,
        followUpAfterBusinessDays: isFollowUpDays(days) ? days : DEFAULT_FOLLOW_UP_DAYS,
        timeZone: settings?.timeZone ?? "America/Sao_Paulo",
        now,
      });
    }
    // Only if sync didn't see a newer version meanwhile: then it stays PENDING, and the
    // job already queued for that version runs next ("stately" queue).
    await tx.thread.updateMany({
      where: { id: threadId, OR: [{ historyId: null }, { historyId: { lte: historyId ?? 0n } }] },
      // analyzedAt: for the admin sync delay and analysis time (PRD 0006 req. 20, D147).
      data: { analysisState, analyzedHistoryId: historyId, analyzedAt: now },
    });
  });

  // 8.1, D16: companies the LLM named, for free-mail contacts the domain can't name.
  if (companies.length) await applyLlmCompanies(deps.db, userId, companies);

  if (analysisState === "FAILED") return { status: "fallback" };
  log.info("thread analyzed", {
    category: placement.category,
    promptVersion: prompt.id,
    omitted: prompt.omitted,
    reopened: status.reopened,
  });
  return { status: "done", category: placement.category, reopened: status.reopened };
}

/** PRD req. 19. The board adds the link to Gmail. */
export const FALLBACK_SUMMARY = "Não foi possível resumir";

function noteFromAnalysis(
  analysis: NormalizedAnalysis,
  llm: { category: NoteContent["llmCategory"]; skipReason: NoteContent["skipReason"] },
  placement: { category: NoteContent["category"]; skipReason: NoteContent["skipReason"] },
  source: Pick<NoteContent, "promptVersion" | "llmProvider" | "llmModel" | "sortAt">,
): NoteContent {
  const { title, summary, task, action_kind: actionKind, due_date: dueDate } = analysis;
  // The rest of the answer, for the conversation page (7.x) and contacts.
  const output = {
    waiting_on_you: analysis.waiting_on_you,
    key_dates: analysis.key_dates,
    timeline: analysis.timeline,
    why_flagged: analysis.why_flagged,
    companies: analysis.companies,
  } satisfies Prisma.InputJsonValue;
  return {
    llmCategory: llm.category,
    llmSkipReason: llm.skipReason,
    category: placement.category,
    skipReason: placement.skipReason,
    actionKind: actionKind ? actionKindToDb[actionKind] : null,
    title,
    summary,
    task,
    dueDate: dateOnly(dueDate),
    output,
    ...source,
  };
}
