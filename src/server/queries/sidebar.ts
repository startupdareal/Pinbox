import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SidebarBoard } from "@/components/sidebar/SidebarView";
import { requireUser } from "../auth/session";
import type { SyncStatusData } from "@/lib/sync-status";
import { getContact } from "../account/features";
import { getDb } from "../db";
import { loadSyncStatus } from "./sync-status";

export type SidebarData = {
  email: string;
  boards: SidebarBoard[];
  sync: SyncStatusData;
  /** "Sugerir quadros" needs a working AI connection (PRD 0008 req. 4, D199). */
  canSuggest: boolean;
  /** The feature is off: the locked button shows, whatever `canSuggest` says (PRD 0010, D244). */
  suggestLocked: boolean;
};

/**
 * The connected Gmail address, sync status, the user's custom boards (oldest first) and
 * whether "Sugerir quadros" shows.
 */
export async function loadSidebar(
  db: Pick<
    PrismaClient,
    "googleAccount" | "customBoard" | "settings" | "llmConnection" | "userFeature"
  >,
  user: { id: string; email: string },
): Promise<SidebarData> {
  const [account, boards, sync, llm] = await Promise.all([
    db.googleAccount.findUnique({ where: { userId: user.id }, select: { email: true } }),
    db.customBoard.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    loadSyncStatus(db, user.id),
    db.llmConnection.findUnique({ where: { userId: user.id }, select: { status: true } }),
  ]);
  // The Gmail address is the Google account's; it equals the sign-in email for Google users.
  return {
    email: account?.email ?? user.email,
    boards,
    sync,
    canSuggest: llm?.status === "CONNECTED",
    // The flags come with the sync status, one query (PRD 0010 req. 21).
    suggestLocked: sync.features?.boardSuggestions === false,
  };
}

/** Sidebar data for the signed-in user. Redirects to /entrar when there is none. */
export async function getSidebarData(): Promise<SidebarData & { supportEmail: string | null }> {
  const user = await requireUser();
  const data = await loadSidebar(getDb(), user);
  return { ...data, supportEmail: getContact().supportEmail };
}
