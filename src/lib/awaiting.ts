// "Aguardando resposta" (PRD 0005): emails the user sent that are still waiting for a
// reply. The feature's fixed numbers, in one place.

/** "Avisar para cobrar depois de": business days (PRD 0005 req. 3, D89). */
export const FOLLOW_UP_DAYS = [2, 3, 5, 7] as const;
export type FollowUpDays = (typeof FOLLOW_UP_DAYS)[number];
export const DEFAULT_FOLLOW_UP_DAYS: FollowUpDays = 3;

export const isFollowUpDays = (value: number): value is FollowUpDays =>
  (FOLLOW_UP_DAYS as readonly number[]).includes(value);

/** Calendar days of silence after the last send before the cycle closes (req. 17, D93). */
export const NO_ANSWER_DAYS = 30;

/** Sent emails to more recipients than this (To + Cc) never become post-its (req. 7, D94). */
export const AWAITING_MAX_RECIPIENTS = 10;

/** The longest `waitFor` line the AI may write (req. 2, D110). */
export const WAIT_FOR_MAX_CHARS = 60;
