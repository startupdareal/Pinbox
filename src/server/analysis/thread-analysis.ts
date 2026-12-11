import { z } from "zod";
import type { ActionKind, NoteCategory, SkipReason } from "@/generated/prisma/enums";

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
] as const;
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

export const threadAnalysisSchema = z
  .object({
    category: z
      .enum(CATEGORIES)
      .describe(
        "The first that applies, in this order: needs_reply, needs_action, deadline, good_to_know. skipped for newsletters, notifications, receipts, promotions and anything not important.",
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
    if (value.category === "deadline" && value.due_date === null && value.key_dates.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["due_date"],
        message: "A deadline needs due_date (or at least one key_dates item).",
      });
    }
  });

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
    companies,
    events: analysis.category === "skipped" ? [] : (analysis.events ?? []),
  };
}

// ─── Mapping to the database enums ──────────────────────────────────────────

export const categoryToDb: Record<Category, NoteCategory> = {
  needs_reply: "NEEDS_REPLY",
  needs_action: "NEEDS_ACTION",
  deadline: "DEADLINE",
  good_to_know: "GOOD_TO_KNOW",
  skipped: "SKIPPED",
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
