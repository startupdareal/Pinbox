// The proxy's early staff check for /admin (PRD 0006 req. 2, D129): one read from the
// session cookie's token to a staff row. Not the security boundary: requireStaff() is.

import { createHash } from "node:crypto";
import { getDb } from "../db";

/** True when the cookie's session is valid and belongs to a staff member. */
export async function isStaffSessionToken(token: string): Promise<boolean> {
  // Sessions store the SHA-256 of the cookie's token (src/server/auth/adapter.ts).
  const sessionToken = createHash("sha256").update(token).digest("hex");
  const session = await getDb().session.findUnique({
    where: { sessionToken },
    select: { expires: true, user: { select: { staffMember: { select: { id: true } } } } },
  });
  return Boolean(session && session.expires > new Date() && session.user.staffMember);
}
