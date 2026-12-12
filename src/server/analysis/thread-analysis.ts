import { z } from "zod";
import type { ActionKind, NoteCategory, SkipReason } from "@/generated/prisma/enums";
import { WAIT_FOR_MAX_CHARS } from "@/lib/awaiting";

// What the LLM returns for one thread (PRD req. 15–18, 36; task 5.1). The gateway sends
// this schema to the provider as JSON Schema (z.toJSONSchema) and validates the answer
// against it; an invalid answer is retried once with the problems listed (req. 19).
//
// Kept convertible to JSON Schema: no transforms. Rules between fields are refinements,
// which the provider doesn't see but validation enforces. `normalizeAnalysis` then
// drops fields that don't belong to the category, so a stray field never costs a retry.
//
// Field names are snake_case, as the PRD and the prompt (5.2) name them. Every field is
// present on every answer (null or [] when empty): simpler for models with structured
// output, and a skipped thread still has a title and summary for when Settings bring it
// onto the board (D13, "Newsletters e promoções").

export const TITLE_MAX = 60;
export const SUMMARY_MAX = 220;
export const TASK_MAX = 60;
export const SHORT_TEXT_MAX = 160;
export const WHY_FLAGGED_MAX_ITEMS = 3;
/** Agenda events (PRD 0002 req. 41). */
export const EVENTS_MAX = 5;
export const EVENT_TITLE_MAX = 60;
export const EVENT_LOCATION_MAX = 80;
export const EVENT_REASON_MAX = 120;
export const EVENT_STATUSES = ["confirmed", "proposed", "awaiting_reply"] as const;

export const CATEGORIES = [
  "needs_reply",
  "needs_action",
  "deadline",
  "good_to_know",
  "skipped",
  // PRD 0005 req. 8 (classify-thread.v3): an email the user sent that waits for a reply.
  "awaiting_reply",
] as const;
/** What the AI may answer when the user's message isn't the last one, or failed the pre-filter. */
const INCOMING_CATEGORIES = CATEGORIES.filter((c) => c !== "awaiting_reply") as [
  Exclude<(typeof CATEGORIES)[number], "awaiting_reply">,
  ...Exclude<(typeof CATEGORIES)[number], "awaiting_reply">[],
];
export const SKIP_REASONS = [
  "newsletter",
  "notification",
  "receipt",
  "promotion",
  "other",
] as const;
/** D9: what kind of action a Needs action note asks for; picks the tag's label. */
export const ACTION_KINDS = ["form", "download", "sign", "pay", "book", "other"] as const;

export type Category = (typeof CATEGORIES)[number];

const text = (max: number) => z.string().trim().min(1).max(max);
const isoDate = z.iso.date();

const waitingItem = z
  .object({
    text: text(SHORT_TEXT_MAX).describe("What the user was asked to do, in one short sentence."),
    asked_on: isoDate.nullable().describe("Date it was asked (YYYY-MM-DD), or null."),
  })
  .strict();

const keyDate = z
  .object({
    date: isoDate.describe("YYYY-MM-DD."),
    label: text(TITLE_MAX).describe('What happens on that date, e.g. "Prazo da inscrição".'),
  })
  .strict();

const timelineItem = z
  .object({
    from: text(80).describe("Sender's name as shown in the email (or the address)."),
    date: isoDate.describe("Date the message was sent (YYYY-MM-DD)."),
    gist: text(SHORT_TEXT_MAX).describe("One sentence: what this message says."),
  })
  .strict();

const companyItem = z
  .object({
    email: z.email().max(254).describe("A sender's address, exactly as in the thread."),
    company: text(80).describe(
      "Their company or organization, only when the thread makes it clear.",
    ),
  })
  .strict();

/**
 * An appointment the thread names (PRD 0002 req. 41; classify-thread.v2). Times are the
 * user's local time without an offset (D47): Pinbox converts them. `start` is a plain
 * string, not a pattern, so an odd value drops that one event when it's placed
 * (src/server/calendar/events.ts) instead of failing the whole answer.
 */
const eventItem = z
  .object({
    title: text(EVENT_TITLE_MAX).describe(
      `What it is, at most ${EVENT_TITLE_MAX} characters, e.g. "Entrevista: etapa de system design".`,
    ),
    start: z
      .string()
      .trim()
      .min(1)
      .max(25)
      .describe(
        'Local date and time without offset, "YYYY-MM-DDTHH:MM", or the date "YYYY-MM-DD" when all_day.',
      ),
    end: z
      .string()
      .trim()
      .min(1)
      .max(25)
      .nullable()
      .describe("Same format as start, or null (a timed event then lasts 1 hour)."),
    all_day: z.boolean().describe("true when the email gives a date but no time."),
    location: text(EVENT_LOCATION_MAX)
      .nullable()
      .describe('Where, e.g. "Zoom (link no e-mail)", or null.'),
    participants: z
      .array(text(80))
      .max(10)
      .describe("Names of the people involved besides the user. [] if none."),
    status: z
      .enum(EVENT_STATUSES)
      .describe(
        "confirmed: agreed in the email. proposed: suggested, not yet agreed. awaiting_reply: someone waits for the user to accept or answer.",
      ),
    reason: text(EVENT_REASON_MAX).describe(
      `Why it's an appointment, one sentence, at most ${EVENT_REASON_MAX} characters.`,
    ),
  })
  .strict();

/** The main person a sent email went to (PRD 0005 req. 8, D98). */
const recipientItem = z
  .object({
    name: text(80).describe("The person's name as written in the thread."),
    company: text(80).nullable().describe("Their company or organization, or null when unclear."),
  })
  .strict();

/**
 * The answer's schema. `awaitingAllowed`: the user's own message is the last one and passed
 * the pre-filter (PRD 0005 req. 7–8); only then is `awaiting_reply` offered, so the model
 * can't pick it for an incoming email.
 */
export const analysisSchema = (awaitingAllowed: boolean) =>
  z
    .object({
      category: z
        .enum(awaitingAllowed ? CATEGORIES : INCOMING_CATEGORIES)
        .describe(
          awaitingAllowed
            ? "awaiting_reply when the user's last message asks for a reply. Otherwise the first that applies, in this order: needs_reply, needs_action, deadline, good_to_know. skipped for newsletters, notifications, receipts, promotions and anything not important."
            : "The first that applies, in this order: needs_reply, needs_action, deadline, good_to_know. skipped for newsletters, notifications, receipts, promotions and anything not important.",
        ),
      skip_reason: z
        .enum(SKIP_REASONS)
        .nullable()
        .describe("Required when category is skipped; null otherwise."),
      title: text(TITLE_MAX).describe(`At most ${TITLE_MAX} characters.`),
      summary: text(SUMMARY_MAX).describe(`At most ${SUMMARY_MAX} characters.`),
      task: text(TASK_MAX)
        .nullable()
        .describe(
          `Required when category is needs_action: what to do, at most ${TASK_MAX} characters, e.g. "preencher o formulário de inscrição". null otherwise.`,
        ),
      action_kind: z
        .enum(ACTION_KINDS)
        .nullable()
        .describe("For needs_action: the kind of action. null otherwise."),
      due_date: isoDate
        .nullable()
        .describe("The date that matters most (YYYY-MM-DD), for any category, or null."),
      // Longer than the 60 the prompt asks for: normalizeAnalysis cuts it, instead of a retry (D110).
      wait_for: text(2 * WAIT_FOR_MAX_CHARS)
        .nullable()
        .describe(
          `Required when category is awaiting_reply: the reply the user expects, at most ${WAIT_FOR_MAX_CHARS} characters, e.g. "aprovação da proposta". null otherwise.`,
        ),
      recipient: recipientItem
        .nullable()
        .describe("For awaiting_reply: the main person the email went to. null otherwise."),
      waiting_on_you: z.array(waitingItem).max(10),
      key_dates: z.array(keyDate).max(10),
      timeline: z.array(timelineItem).max(50).describe("One item per message, oldest first."),
      why_flagged: z
        .array(text(100))
        .min(1)
        .max(WHY_FLAGGED_MAX_ITEMS)
        .describe("1 to 3 short reasons for the category."),
      companies: z
        .array(companyItem)
        .max(20)
        .optional()
        .describe("Senders whose company is clear from the thread. Leave out or [] if none."),
      events: z
        .array(eventItem)
        .max(EVENTS_MAX)
        .optional()
        .describe(
          "Meetings, interviews, calls and other appointments with a concrete date in the thread. Leave out or [] if none.",
        ),
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.category === "skipped" && value.skip_reason === null) {
        ctx.addIssue({
          code: "custom",
          path: ["skip_reason"],
          message: "Required when category is skipped.",
        });
      }
      if (value.category === "needs_action" && value.task === null) {
        ctx.addIssue({
          code: "custom",
          path: ["task"],
          message: "Required when category is needs_action.",
        });
      }
      if (
        value.category === "deadline" &&
        value.due_date === null &&
        value.key_dates.length === 0
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["due_date"],
          message: "A deadline needs due_date (or at least one key_dates item).",
        });
      }
      if (value.category === "awaiting_reply" && value.wait_for === null) {
        ctx.addIssue({
          code: "custom",
          path: ["wait_for"],
          message: "Required when category is awaiting_reply.",
        });
      }
    });

/** The full schema, `awaiting_reply` included: for types, tests and the evals. */
export const threadAnalysisSchema = analysisSchema(true);

export type ThreadAnalysis = z.infer<typeof threadAnalysisSchema>;

/** The analysis with the fields that don't belong to its category cleared. */
export type NormalizedAnalysis = Omit<ThreadAnalysis, "companies" | "events"> & {
  companies: NonNullable<ThreadAnalysis["companies"]>;
  /** [] for a skipped thread: its events are never created (D48). */
  events: NonNullable<ThreadAnalysis["events"]>;
};

export type ExtractedEvent = NonNullable<ThreadAnalysis["events"]>[number];

/**
 * Clears what doesn't belong to the category (a task on a reply note, a skip reason on
 * a board note…), fills `due_date` for deadlines from the earliest key date, and drops
 * duplicate companies. Run after validation, before saving.
 */
export function normalizeAnalysis(analysis: ThreadAnalysis): NormalizedAnalysis {
  const isAction = analysis.category === "needs_action";
  const isAwaiting = analysis.category === "awaiting_reply";
  const dueDate =
    analysis.due_date ??
    (analysis.category === "deadline"
      ? ([...analysis.key_dates].map((d) => d.date).sort()[0] ?? null)
      : null);
  const seen = new Set<string>();
  const companies = (analysis.companies ?? []).filter(({ email }) => {
    const key = email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...analysis,
    skip_reason: analysis.category === "skipped" ? analysis.skip_reason : null,
    task: isAction ? analysis.task : null,
    action_kind: isAction ? analysis.action_kind : null,
    due_date: dueDate,
    wait_for: isAwaiting && analysis.wait_for ? cutWaitFor(analysis.wait_for) : null,
    recipient: isAwaiting ? analysis.recipient : null,
    companies,
    events: analysis.category === "skipped" ? [] : (analysis.events ?? []),
  };
}

/** At most 60 characters, cut at the last whole word, with "…" when cut (D110). */
export function cutWaitFor(value: string): string {
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length <= WAIT_FOR_MAX_CHARS) return text;
  const room = text.slice(0, WAIT_FOR_MAX_CHARS - 1);
  const space = room.lastIndexOf(" ");
  return `${(space > 0 ? room.slice(0, space) : room).replace(/[\s,;:.–-]+$/, "")}…`;
}

// ─── Mapping to the database enums ──────────────────────────────────────────

export const categoryToDb: Record<Category, NoteCategory> = {
  needs_reply: "NEEDS_REPLY",
  needs_action: "NEEDS_ACTION",
  deadline: "DEADLINE",
  good_to_know: "GOOD_TO_KNOW",
  skipped: "SKIPPED",
  awaiting_reply: "AWAITING_REPLY",
};

export const skipReasonToDb: Record<(typeof SKIP_REASONS)[number], SkipReason> = {
  newsletter: "NEWSLETTER",
  notification: "NOTIFICATION",
  receipt: "RECEIPT",
  promotion: "PROMOTION",
  other: "OTHER",
};

export const actionKindToDb: Record<(typeof ACTION_KINDS)[number], ActionKind> = {
  form: "FORM",
  download: "DOWNLOAD",
  sign: "SIGN",
  pay: "PAY",
  book: "BOOK",
  other: "OTHER",
};
