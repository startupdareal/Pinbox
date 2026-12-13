// Writing funnel events (PRD 0006 req. 6). The browser's come through /api/funnel; the three
// once-per-user ones are written by the server where they happen (task 2.4).

import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { BROWSER_FUNNEL_EVENTS, FUNNEL_SESSION_ID } from "@/lib/funnel";

type Db = Pick<PrismaClient, "funnelEvent">;

const sessionId = z.string().regex(FUNNEL_SESSION_ID);

/** What /api/funnel accepts: a browser event, or the post-sign-in link of D133. */
export const funnelBodySchema = z.union([
  z.strictObject({ name: z.enum(BROWSER_FUNNEL_EVENTS), sessionId }),
  z.strictObject({ link: sessionId }),
]);
export type FunnelBody = z.infer<typeof funnelBodySchema>;

/** A browser event, without any user: the browser is anonymous until sign-in. */
export async function recordBrowserEvent(
  db: Db,
  event: { name: (typeof BROWSER_FUNNEL_EVENTS)[number]; sessionId: string },
  at = new Date(),
): Promise<void> {
  await db.funnelEvent.create({ data: { name: event.name, sessionId: event.sessionId, at } });
}
