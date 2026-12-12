import type { NoteCategory, NoteStatus } from "@/generated/prisma/enums";
import type { ContactStatusKind } from "@/lib/contacts";
import type { ContactStatus } from "@/lib/copy";

// A contact's status on the Contacts screen (PRD req. 38; task 8.2), from the notes of
// the threads they're in. The first rule that matches wins:
//
//   1. "Esperando por você"  an open Needs reply note
//   2. "Prazo dd/mm"         an open Deadline note (the earliest due date)
//   3. "Precisa de ação"     an open Needs action note
//   4. "Aguardando resposta" the recipient of an open Aguardando post-it (PRD 0005 req. 32)
//   5. "Sem contato"         no email either way in 30 days, after 3+ emails from the user
//   6. "Em dia"              anything else
//
// The order follows the board's and the design's filters (Esperando, Prazos, Precisa de
// ação). Only notes on the board count: skipped notes, notes marked done or expired, and
// Good to know notes ask nothing of the user, so they leave the contact "Em dia".

/** PRD req. 38: "no email in the last 30 days"… */
export const OUT_OF_TOUCH_DAYS = 30;
/** …"with someone the user had emailed at least 3 times before". */
export const OUT_OF_TOUCH_MIN_EMAILS = 3;

/** The filters' order on the Contacts screen. */
export const CONTACT_STATUS_ORDER: ContactStatusKind[] = [
  "WAITING_ON_YOU",
  "DEADLINE",
  "NEEDS_ACTION",
  "AWAITING_REPLY",
  "OUT_OF_TOUCH",
  "UP_TO_DATE",
];

export type StatusNote = {
  category: NoteCategory;
  status: NoteStatus;
  dueDate: Date | null;
};

export type StatusInput = {
  notes: StatusNote[];
  lastEmailAt: Date;
  emailsFromUser: number;
  /** They're the recipient of an open Aguardando post-it, waiting or due (not bounced). */
  owesReply?: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function contactStatus(input: StatusInput, now: Date): ContactStatus {
  const open = input.notes.filter((note) => note.status === "OPEN");
  if (open.some((note) => note.category === "NEEDS_REPLY")) return { kind: "WAITING_ON_YOU" };

  // D22: every Deadline note has a date; one without (older data) counts as an action.
  const deadlines = open
    .filter((note) => note.category === "DEADLINE")
    .map((note) => note.dueDate)
    .filter((date): date is Date => date !== null)
    .sort((a, b) => a.getTime() - b.getTime());
  if (deadlines.length) return { kind: "DEADLINE", dueDate: deadlines[0] };

  if (open.some((note) => note.category === "NEEDS_ACTION" || note.category === "DEADLINE")) {
    return { kind: "NEEDS_ACTION" };
  }

  if (input.owesReply) return { kind: "AWAITING_REPLY" };

  const quietSince = now.getTime() - OUT_OF_TOUCH_DAYS * DAY_MS;
  if (input.lastEmailAt.getTime() < quietSince && input.emailsFromUser >= OUT_OF_TOUCH_MIN_EMAILS) {
    return { kind: "OUT_OF_TOUCH" };
  }
  return { kind: "UP_TO_DATE" };
}
