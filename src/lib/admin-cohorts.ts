// The retention table's shape (PRD 0006 req. 17, D140), shared by the metric query
// (server/admin/retention.ts), the table and the demo. No server code here: the table also
// renders in the browser, in the demo's admin area.

/** "Ativos depois de N semanas": the columns. */
export const COHORT_WEEKS = [1, 2, 4, 8] as const;
/** Signup weeks shown, this week included. */
export const COHORT_ROWS = 8;
