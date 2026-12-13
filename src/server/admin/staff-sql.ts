// The one staff exclusion every metric query uses (PRD 0006 req. 5, D162).

import { Prisma } from "@/generated/prisma/client";

/**
 * `NOT EXISTS (… staff_members …)` for a user-id column such as `f.user_id`. The column is
 * code, never input: anything but `alias.column` throws.
 */
export function notStaff(column: string): Prisma.Sql {
  if (!/^[a-z_]+\.[a-z_]+$/.test(column)) throw new Error(`Bad column for notStaff: ${column}`);
  return Prisma.raw(`NOT EXISTS (SELECT 1 FROM staff_members sm WHERE sm.user_id = ${column})`);
}
