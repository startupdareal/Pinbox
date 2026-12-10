import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SidebarBoard } from "@/components/sidebar/SidebarView";
import { requireUser } from "../auth/session";
import type { SyncStatusData } from "@/lib/sync-status";
import { getDb } from "../db";
import { loadSyncStatus } from "./sync-status";

export type SidebarData = { email: string; boards: SidebarBoard[]; sync: SyncStatusData };

/** The connected Gmail address, sync status and the user's custom boards, oldest first. */
export async function loadSidebar(
  db: Pick<PrismaClient, "googleAccount" | "customBoard" | "settings">,
  user: { id: string; email: string },
): Promise<SidebarData> {
  const [account, boards, sync] = await Promise.all([
    db.googleAccount.findUnique({ where: { userId: user.id }, select: { email: true } }),
    db.customBoard.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    loadSyncStatus(db, user.id),
  ]);
  // The Gmail address is the Google account's; it equals the sign-in email for Google users.
  return { email: account?.email ?? user.email, boards, sync };
}

/** Sidebar data for the signed-in user. Redirects to /entrar when there is none. */
export async function getSidebarData(): Promise<SidebarData> {
  const user = await requireUser();
  return loadSidebar(getDb(), user);
}
