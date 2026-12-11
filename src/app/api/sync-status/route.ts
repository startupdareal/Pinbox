import { getCurrentUser, unauthorized } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { loadSyncStatus } from "@/server/queries/sync-status";

/** The signed-in user's sync status, polled by the status line (task 4.7, D18). */
export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const status = await loadSyncStatus(getDb(), user.id);
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}
