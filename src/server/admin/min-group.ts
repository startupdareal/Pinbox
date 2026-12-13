// The minimum group (PRD 0006 req. 10, D139): a breakdown over fewer than 10 distinct
// people is never shown. Totals over the whole base don't go through here.

export const MIN_GROUP = 10;

export type Guarded<T> = { hidden: true } | { hidden: false; value: T };

/** `value` when `people` distinct users are behind it, else hidden. */
export function minGroup<T>(people: number, value: T): Guarded<T> {
  return people >= MIN_GROUP ? { hidden: false, value } : { hidden: true };
}
