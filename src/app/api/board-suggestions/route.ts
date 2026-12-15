import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser, unauthorized } from "@/server/auth/session";
import { featureLocked, getFeatures } from "@/server/account/features";
import { readSuggestionBatch } from "@/server/boards/suggest";

// The "Sugerir quadros" panel polls this while its batch is made (PRD 0008 req. 16, D202).
// It only reads: starting a request is the server action requestBoardSuggestions, so a
// prefetch or a retry of this GET never starts an AI call.

const batchId = z.uuid();

export async function GET(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!(await getFeatures(user.id)).boardSuggestions) return featureLocked();
  const batch = batchId.safeParse(request.nextUrl.searchParams.get("batch"));
  if (!batch.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const poll = await readSuggestionBatch(user.id, batch.data);
  return Response.json(poll, { headers: { "Cache-Control": "no-store" } });
}
