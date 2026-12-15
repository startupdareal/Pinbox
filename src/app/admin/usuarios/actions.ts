"use server";

// Usuários' actions (PRD 0006 req. 28, 30, 31; D152, D156, D157). Each checks staff first
// and writes its log row before anything goes back.

import { getEnv } from "@/env";
import { emailMatches } from "@/lib/admin-users";
import { featureDetail, isFeatureName, type FeatureName } from "@/lib/features";
import { setFeature } from "@/server/account/features";
import { deleteAccount } from "@/server/account/delete-account";
import { requestResync } from "@/server/admin/resync";
import { requireStaff, staffAccess } from "@/server/admin/staff";
import { userDetails, type UserDetails } from "@/server/admin/users";
import { secrets } from "@/server/crypto/encryption";
import { getDb } from "@/server/db";
import { grantKey } from "@/server/funnel/server-events";
import { enqueue, getBoss } from "@/server/jobs/queue";
import { log } from "@/server/log";

const isId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export type OpenedUser = { details: UserDetails; openedAt: Date } | null;

/** Opening the drawer: one VIEW_USER row per opening, reloads included (D152). */
export async function openUser(userId: string): Promise<OpenedUser> {
  const staff = await requireStaff();
  if (!isId(userId)) return null;
  return staffAccess(staff, "VIEW_USER", userId, async () => {
    const now = new Date();
    const details = await userDetails(getDb(), userId, now);
    return details && { details, openedAt: now };
  });
}

export type ResyncAnswer = "requested" | "not_connected" | "failed";

/** "Pedir nova sincronização" (req. 30, D156). */
export async function resyncUser(userId: string): Promise<ResyncAnswer> {
  const staff = await requireStaff();
  if (!isId(userId)) return "failed";
  try {
    const result = await staffAccess(staff, "RESYNC_USER", userId, () =>
      requestResync({ db: getDb(), enqueue: (name, id) => enqueue(name, { userId: id }) }, userId),
    );
    return result.ok ? "requested" : "not_connected";
  } catch (error) {
    log.error("admin resync failed", { userId, err: error });
    return "failed";
  }
}

export type DeleteAnswer = "deleted" | "wrong_email" | "not_allowed" | "failed";

/** "Excluir conta" (req. 31, D157): ADMIN only, the email checked again here. */
export async function deleteUser(userId: string, typedEmail: string): Promise<DeleteAnswer> {
  const staff = await requireStaff("ADMIN");
  if (!isId(userId) || typeof typedEmail !== "string") return "failed";
  if (userId === staff.userId) return "not_allowed";
  const db = getDb();
  const target = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, staffMember: { select: { role: true } } },
  });
  if (!target) return "failed";
  if (target.staffMember) return "not_allowed";
  if (!emailMatches(typedEmail, target.email)) return "wrong_email";
  try {
    // The DELETE_USER row is written first and keeps the target's ID after it's gone.
    const result = await staffAccess(staff, "DELETE_USER", userId, async () =>
      deleteAccount(
        {
          db,
          box: secrets(),
          grantKey: grantKey(getEnv()),
          boss: await getBoss(),
          fetch: globalThis.fetch,
          log: log.child({ module: "admin-delete" }),
        },
        userId,
      ),
    );
    return result.ok ? "deleted" : result.reason === "staff" ? "not_allowed" : "failed";
  } catch (error) {
    log.error("admin account deletion failed", { userId, err: error });
    return "failed";
  }
}

export type FeatureAnswer = "saved" | "not_allowed" | "failed";

/**
 * A "Funcionalidades" switch (PRD 0010 req. 6, D234): ADMIN only. Logs SET_FEATURE with
 * the detail first, then upserts the row. Nothing else about the user changes (req. 8).
 */
export async function setUserFeature(
  userId: string,
  feature: FeatureName,
  enabled: boolean,
): Promise<FeatureAnswer> {
  const staff = await requireStaff();
  if (staff.role !== "ADMIN") return "not_allowed";
  if (!isId(userId) || !isFeatureName(feature) || typeof enabled !== "boolean") return "failed";
  const db = getDb();
  if (!(await db.user.findUnique({ where: { id: userId }, select: { id: true } }))) return "failed";
  try {
    await staffAccess(
      staff,
      "SET_FEATURE",
      userId,
      () => setFeature(db, { userId, feature, enabled, staffMemberId: staff.memberId }),
      featureDetail(feature, enabled),
    );
    return "saved";
  } catch (error) {
    log.error("admin feature change failed", { userId, feature, err: error });
    return "failed";
  }
}
