import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { ActionKind, NoteCategory, PrismaClient } from "@/generated/prisma/client";
import { boardAwaiting, DEFAULT_FOLLOW_UP_DAYS, isFollowUpDays } from "@/lib/awaiting";
import { awaitingReasons } from "@/lib/awaiting-copy";
import type { BoardAwaiting } from "@/lib/board";
import { gmailThreadUrl } from "@/lib/gmail-link";
import { requireUser } from "../auth/session";
import { getDb } from "../db";
import { LATEST_CYCLE } from "./board";
import { loadSyncStatus } from "./sync-status";

// The conversation page, /conversa/<threadId> (PRD req. 32–35; task 7.1): the stored
// LLM output plus the thread's details. Only the user's own threads, and only ones with
// a note: anything else is a 404, so an id never reveals whether a thread exists.

export type ConversationPerson = {
  name: string | null;
  email: string;
  /** From the contacts table (8.x) or, failing that, from the analysis. */
  company: string | null;
};

export type ConversationTimelineItem = {
  from: string;
  /** YYYY-MM-DD. */
  date: string;
  gist: string;
  /** Written by the user: the design shows "Você" and a lime avatar. */
  fromUser: boolean;
};

export type ConversationData = {
  threadId: string;
  category: NoteCategory;
  actionKind: ActionKind | null;
  title: string;
  summary: string;
  task: string | null;
  /** YYYY-MM-DD. */
  dueDate: string | null;
  /** The analysis failed (gray fallback note): no sections, only the summary. */
  failed: boolean;
  messageCount: number;
  /** ISO times. */
  firstMessageAt: string;
  lastMessageAt: string;
  /** Everyone else in the headers, first seen first. The user isn't listed here. */
  people: ConversationPerson[];
  /** Messages the user sent in this thread: "1 resposta nesta conversa". */
  userReplies: number;
  waitingOnYou: { text: string; askedOn: string | null }[];
  keyDates: { date: string; label: string }[];
  /** Oldest first. */
  timeline: ConversationTimelineItem[];
  whyFlagged: string[];
  /** Opens the thread in Gmail (PRD req. 34). */
  gmailUrl: string;
  /** An "Aguardando resposta" note's cycle (PRD 0005 req. 31); null for other notes. */
  awaiting: (BoardAwaiting & { noteId: string }) | null;
};

const address = z.object({ name: z.string().nullable().optional(), email: z.string() });
const addresses = z.array(address).catch([]);

/** Keeps the items that still match, so an older or odd output never breaks the page. */
function items<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

const isoDate = z.iso.date();
const waitingSchema = z.object({ text: z.string().min(1), asked_on: isoDate.nullable() });
const keyDateSchema = z.object({ date: isoDate, label: z.string().min(1) });
const timelineSchema = z.object({
  from: z.string().min(1),
  date: isoDate,
  gist: z.string().min(1),
});
const companySchema = z.object({ email: z.string(), company: z.string().min(1) });

const normalize = (value: string) => value.trim().toLowerCase();

export async function loadConversation(
  db: Pick<PrismaClient, "thread" | "contact" | "googleAccount" | "settings">,
  userId: string,
  threadId: string,
  now: Date = new Date(),
): Promise<ConversationData | null> {
  if (!z.uuid().safeParse(threadId).success) return null;
  const thread = await db.thread.findFirst({
    where: { id: threadId, userId, note: { isNot: null } },
    select: {
      id: true,
      gmailThreadId: true,
      messageCount: true,
      firstMessageAt: true,
      lastMessageAt: true,
      analysisState: true,
      note: {
        select: {
          id: true,
          status: true,
          followUps: LATEST_CYCLE,
          category: true,
          actionKind: true,
          title: true,
          summary: true,
          task: true,
          dueDate: true,
          output: true,
        },
      },
      messages: {
        orderBy: { sentAt: "asc" },
        select: {
          fromName: true,
          fromEmail: true,
          toAddresses: true,
          ccAddresses: true,
          isFromUser: true,
        },
      },
    },
  });
  if (!thread?.note) return null;
  const { note } = thread;

  // Who the user is in this thread: the connected address and any address they sent from.
  const account = await db.googleAccount.findUnique({ where: { userId }, select: { email: true } });
  const userEmails = new Set<string>(account ? [normalize(account.email)] : []);
  const userNames = new Set<string>(["você", "voce", "you", "eu", "me"]);
  for (const message of thread.messages) {
    if (!message.isFromUser) continue;
    userEmails.add(normalize(message.fromEmail));
    if (message.fromName) userNames.add(normalize(message.fromName));
  }

  // Everyone in the headers, in the order they first appear; the name seen first wins.
  const people = new Map<string, { name: string | null; email: string }>();
  const add = (name: string | null | undefined, email: string) => {
    const key = normalize(email);
    if (!key || userEmails.has(key)) return;
    const known = people.get(key);
    if (!known) people.set(key, { name: name?.trim() || null, email: key });
    else if (!known.name && name?.trim()) known.name = name.trim();
  };
  for (const message of thread.messages) {
    add(message.fromName, message.fromEmail);
    for (const to of addresses.parse(message.toAddresses)) add(to.name, to.email);
    for (const cc of addresses.parse(message.ccAddresses)) add(cc.name, cc.email);
  }

  const output = (note.output ?? {}) as Record<string, unknown>;
  const fromAnalysis = new Map(
    items(output.companies, companySchema).map((c) => [normalize(c.email), c.company]),
  );
  const contacts = people.size
    ? await db.contact.findMany({
        where: { userId, email: { in: [...people.keys()] } },
        select: { email: true, company: true },
      })
    : [];
  const fromContacts = new Map(contacts.map((c) => [c.email, c.company]));

  const isUser = (from: string) => {
    const key = normalize(from);
    return userNames.has(key) || userEmails.has(key);
  };

  // PRD 0005 req. 31, D118: the cycle, and the reasons from rules instead of the AI's.
  const cycle = note.category === "AWAITING_REPLY" ? note.followUps[0] : undefined;
  const gmailUrl = gmailThreadUrl(thread.gmailThreadId, account?.email);
  let awaiting: ConversationData["awaiting"] = null;
  let whyFlagged = items(output.why_flagged, z.string().min(1));
  if (cycle) {
    const settings = await db.settings.findUnique({
      where: { userId },
      select: { timeZone: true, followUpAfterBusinessDays: true },
    });
    const days = settings?.followUpAfterBusinessDays ?? DEFAULT_FOLLOW_UP_DAYS;
    awaiting = {
      ...boardAwaiting(cycle, note.status === "OPEN", now, { gmailUrl }),
      noteId: note.id,
    };
    if (note.status === "OPEN") {
      whyFlagged = awaitingReasons(
        { state: awaiting.state, autoReplyAt: cycle.autoReplyAt },
        isFollowUpDays(days) ? days : DEFAULT_FOLLOW_UP_DAYS,
        now,
        settings?.timeZone ?? "America/Sao_Paulo",
      );
    }
  }

  return {
    threadId: thread.id,
    category: note.category,
    actionKind: note.actionKind,
    title: note.title,
    summary: note.summary,
    task: note.task,
    dueDate: note.dueDate?.toISOString().slice(0, 10) ?? null,
    failed: thread.analysisState === "FAILED" || note.output === null,
    messageCount: thread.messageCount,
    firstMessageAt: thread.firstMessageAt.toISOString(),
    lastMessageAt: thread.lastMessageAt.toISOString(),
    people: [...people.values()].map((person) => ({
      ...person,
      company: fromContacts.get(person.email) ?? fromAnalysis.get(person.email) ?? null,
    })),
    userReplies: thread.messages.filter((m) => m.isFromUser).length,
    waitingOnYou: items(output.waiting_on_you, waitingSchema).map((w) => ({
      text: w.text,
      askedOn: w.asked_on,
    })),
    keyDates: items(output.key_dates, keyDateSchema).sort((a, b) => a.date.localeCompare(b.date)),
    // Oldest first (PRD req. 33), whatever order the model wrote them in.
    timeline: items(output.timeline, timelineSchema)
      .map((t) => ({ ...t, fromUser: isUser(t.from) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    whyFlagged,
    // D91: the connected account's link, the same builder as the board's "Cobrar".
    gmailUrl,
    awaiting,
  };
}

export type ConversationPageData = {
  conversation: ConversationData;
  timeZone: string;
  /** ISO time the page was made. */
  now: string;
};

/** The signed-in user's conversation, or the 404 page. */
export async function getConversation(threadId: string): Promise<ConversationPageData> {
  const user = await requireUser();
  const db = getDb();
  const conversation = await loadConversation(db, user.id, threadId);
  if (!conversation) notFound();
  const sync = await loadSyncStatus(db, user.id);
  return { conversation, timeZone: sync.timeZone, now: new Date().toISOString() };
}
