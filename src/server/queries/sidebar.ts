import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SidebarBoard } from "@/components/sidebar/SidebarView";
import { requireUser } from "../auth/session";
import { getDb } from "../db";

export type SidebarData = { email: string; boards: SidebarBoard[] };

/** The connected Gmail address and the user's custom boards, oldest first. */
export async function loadSidebar(
  db: Pick<PrismaClient, "googleAccount" | "customBoard">,
  user: { id: string; email: string },
): Promise<SidebarData> {
  const [account, boards] = await Promise.all([
    db.googleAccount.findUnique({ where: { userId: user.id }, select: { email: true } }),
    db.customBoard.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  // The Gmail address is the Google account's; it equals the sign-in email for Google users.
  return { email: account?.email ?? user.email, boards };
}

/** Sidebar data for the signed-in user. Redirects to /entrar when there is none. */
export async function getSidebarData(): Promise<SidebarData> {
  const user = await requireUser();
  return loadSidebar(getDb(), user);
}
