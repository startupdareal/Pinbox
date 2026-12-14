// The staff check (PRD 0006 req. 2, D129). The proxy turns non-staff away from /admin early,
// but this is the real check: every admin page loader and server action calls it first.
// Anyone who isn't staff gets a 404, never a 403 or a redirect, so the area isn't confirmed.

import "server-only";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { AdminAction, StaffRole } from "@/generated/prisma/enums";
import { getCurrentUser } from "../auth/session";
import { getDb } from "../db";
import { clientIp, withAccessLog } from "./access-log";

export type Staff = {
  userId: string;
  /** The StaffMember row's id: who changed a feature (PRD 0010, D246). */
  memberId: string;
  name: string;
  role: StaffRole;
};

/** The signed-in staff member, or null. Once per request. */
export const getStaff = cache(async (): Promise<Staff | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const row = await getDb().staffMember.findUnique({
    where: { userId: user.id },
    select: { id: true, role: true, user: { select: { name: true, email: true } } },
  });
  if (!row) return null;
  return {
    userId: user.id,
    memberId: row.id,
    name: row.user.name || row.user.email,
    role: row.role,
  };
});

/** The staff member, or a 404. With `role: "ADMIN"`, SUPPORT gets the 404 too. */
export async function requireStaff(role?: StaffRole): Promise<Staff> {
  const staff = await getStaff();
  if (!staff || (role && staff.role !== role)) notFound();
  return staff;
}

/** Logs `action` (with this request's IP), then runs `load`. For pages and actions. */
export async function staffAccess<T>(
  staff: Staff,
  action: AdminAction,
  targetUserId: string | null,
  load: () => Promise<T>,
  detail?: string,
): Promise<T> {
  const ip = clientIp(await headers());
  return withAccessLog(
    getDb(),
    { staffUserId: staff.userId, action, targetUserId, ip, detail },
    load,
  );
}
