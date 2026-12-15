// The one source of truth for a user's features (PRD 0010 §4.1, §7). Every server check and
// every page that shows a lock reads them from here; no row means on (D233).
//
// No `import "server-only"`: the worker's jobs (board suggestions, follow-ups, sync status)
// call `featuresFor`, and that import throws anywhere outside Next.js.

import { cache } from "react";
import type { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import {
  FEATURE_LOCKED,
  featuresWithOff,
  type Contact,
  type FeatureName,
  type Features,
} from "@/lib/features";
import { getDb } from "../db";

type Db = Pick<PrismaClient, "userFeature">;

/** One query: the rows that turn something off. For jobs, actions and tests. */
export async function featuresFor(db: Db, userId: string): Promise<Features> {
  const off = await db.userFeature.findMany({
    where: { userId, enabled: false },
    select: { feature: true },
  });
  return featuresWithOff(off.map((row) => row.feature));
}

/** The signed-in request's features, read once per request (React `cache`). */
export const getFeatures = cache((userId: string): Promise<Features> =>
  featuresFor(getDb(), userId),
);

/**
 * Turns a feature on or off (req. 6). Turning it back on keeps the row with
 * `enabled = true` (D233). Touches nothing else: notes, follow-ups and suggestions stay
 * (req. 8).
 */
export async function setFeature(
  db: Db,
  input: {
    userId: string;
    feature: FeatureName;
    enabled: boolean;
    staffMemberId: string;
    now?: Date;
  },
): Promise<void> {
  const changedAt = input.now ?? new Date();
  const change = { enabled: input.enabled, changedByStaffId: input.staffMemberId, changedAt };
  await db.userFeature.upsert({
    where: { userId_feature: { userId: input.userId, feature: input.feature } },
    create: { userId: input.userId, feature: input.feature, ...change },
    update: change,
  });
}

/** A route's answer when its feature is off for the signed-in user (req. 16). */
export function featureLocked(): Response {
  return Response.json({ error: FEATURE_LOCKED }, { status: 403 });
}

/** "Assine agora" and the support link (D242): read here, passed down as props. */
export function getContact(): Contact {
  const env = getEnv();
  return {
    upgradeUrl: env.NEXT_PUBLIC_UPGRADE_URL ?? null,
    supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL ?? null,
  };
}
