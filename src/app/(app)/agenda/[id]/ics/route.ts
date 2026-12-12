import { getEnv } from "@/env";
import { getCurrentUser, unauthorized } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { loadIcsDownload } from "@/server/queries/agenda";

/**
 * "Baixar .ics" (PRD 0002 req. 50, D50): one event as an RFC 5545 file, only for its
 * owner. Anyone else, an unknown id or a hidden event gets a 404.
 */
export async function GET(_request: Request, ctx: RouteContext<"/agenda/[id]/ics">) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  const file = await loadIcsDownload(getDb(), user.id, id, {
    appUrl: getEnv().APP_URL,
    now: new Date(),
  });
  if (!file) return new Response("Não encontrado", { status: 404 });
  return new Response(file.body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
