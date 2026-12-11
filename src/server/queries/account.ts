// The "Conta" card in Settings (task 10.2). Never the tokens.

import { getDb } from "@/server/db";

export type AccountView = {
  email: string;
  status: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED";
} | null;

export async function getAccountView(userId: string, db = getDb()): Promise<AccountView> {
  return db.googleAccount.findUnique({
    where: { userId },
    select: { email: true, status: true },
  });
}
