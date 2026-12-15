import { clientIp } from "@/server/admin/access-log";
import { getDb } from "@/server/db";
import { funnelBodySchema, recordBrowserEvent, recordUpgradeClick } from "@/server/funnel/events";
import { linkFunnelSession } from "@/server/funnel/server-events";
import { createRateLimiter } from "@/server/funnel/rate-limit";
import { getCurrentUser } from "@/server/auth/session";

// The browser's funnel events (PRD 0006 req. 6, D136). No cookie is set and the IP is used
// only for the rate limit: it's never stored or logged.

const MAX_BODY_BYTES = 1024;
const allow = createRateLimiter(60);

export async function POST(request: Request): Promise<Response> {
  if (!allow(clientIp(request.headers) ?? "unknown")) {
    return new Response(null, { status: 429 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const body = funnelBodySchema.safeParse(json);
  if (!body.success) return new Response(null, { status: 400 });

  if ("link" in body.data) {
    // D133: only a signed-in user can claim a tab's signup.
    const user = await getCurrentUser();
    if (!user) return new Response(null, { status: 401 });
    await linkFunnelSession(getDb(), user.id, body.data.link);
  } else if (!("sessionId" in body.data)) {
    // "Assine agora" (PRD 0010, D243): signed-in users only, stored with their id.
    const user = await getCurrentUser();
    if (!user) return new Response(null, { status: 401 });
    await recordUpgradeClick(getDb(), user.id);
  } else {
    await recordBrowserEvent(getDb(), body.data);
  }
  return new Response(null, { status: 204 });
}
