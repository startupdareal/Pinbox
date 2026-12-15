import { z } from "zod";
import { getCurrentUser, unauthorized } from "@/server/auth/session";
import { featureLocked, getFeatures } from "@/server/account/features";
import { markSuggestionsShown } from "@/server/boards/suggest";
import { getDb } from "@/server/db";
import { MAX_SUGGESTIONS } from "@/lib/board-suggestions";

// The panel rendered these cards (PRD 0008 req. 23): `shownAt` is set the first time only.
// Other users' ids are ignored.

const MAX_BODY_BYTES = 1024;
const body = z.object({ ids: z.array(z.uuid()).min(1).max(MAX_SUGGESTIONS) }).strict();

export async function POST(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!(await getFeatures(user.id)).boardSuggestions) return featureLocked();
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });
  await markSuggestionsShown(getDb(), user.id, parsed.data.ids);
  return new Response(null, { status: 204 });
}
