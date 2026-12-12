// Which sent emails may become "Aguardando resposta" (PRD 0005 req. 7), checked before any
// AI call. Pure: saveThread uses it to decide whether a thread of only the user's messages
// is analyzed at all (D10 change), and process-thread uses it to tell the classifier
// whether AWAITING_REPLY is allowed.

import { AWAITING_MAX_RECIPIENTS } from "@/lib/awaiting";
import { readWindowStart, type ReadWindowDays } from "@/lib/read-window";
import { isNoReply } from "../contacts/extract";
import type { Address } from "../gmail/parse";

export type PrefilterMessage = {
  sentAt: Date;
  isFromUser: boolean;
  isAutoReply: boolean;
  isBounce: boolean;
  to: Address[];
  cc: Address[];
};

export type PrefilterSettings = { showAwaitingReply: boolean; readWindowDays: ReadWindowDays };

/**
 * The thread's last message for this feature: automatic replies and bounces don't count,
 * since nobody answered (D100). Messages oldest first.
 */
export function lastRealMessage<M extends PrefilterMessage>(messages: readonly M[]): M | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (!messages[i].isAutoReply && !messages[i].isBounce) return messages[i];
  }
  return null;
}

/** The people the user's message went to, without the user and without duplicates. */
export function recipientsOf(message: PrefilterMessage, userEmail: string): string[] {
  const self = userEmail.trim().toLowerCase();
  const emails = [...message.to, ...message.cc]
    .map((a) => a.email.trim().toLowerCase())
    .filter((email) => email.includes("@") && email !== self);
  return [...new Set(emails)];
}

export type PrefilterResult =
  | { candidate: true }
  | {
      candidate: false;
      reason:
        | "switched_off"
        | "last_not_from_user"
        | "outside_window"
        | "no_recipient"
        | "no_reply_only"
        | "too_many_recipients";
    };

/** PRD 0005 req. 7, every condition. Messages oldest first. */
export function awaitingCandidate(
  messages: readonly PrefilterMessage[],
  settings: PrefilterSettings,
  userEmail: string,
  now: Date,
): PrefilterResult {
  const no = (reason: Extract<PrefilterResult, { candidate: false }>["reason"]) =>
    ({ candidate: false, reason }) as const;
  if (!settings.showAwaitingReply) return no("switched_off");
  const last = lastRealMessage(messages);
  // The last message is the user's, so nobody else wrote after it.
  if (!last || !last.isFromUser) return no("last_not_from_user");
  if (last.sentAt < readWindowStart(now, settings.readWindowDays)) return no("outside_window");
  const recipients = recipientsOf(last, userEmail);
  if (recipients.length === 0) return no("no_recipient");
  if (recipients.every(isNoReply)) return no("no_reply_only");
  if (recipients.length > AWAITING_MAX_RECIPIENTS) return no("too_many_recipients");
  return { candidate: true };
}
