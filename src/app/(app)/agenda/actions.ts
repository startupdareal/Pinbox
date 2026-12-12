"use server";

// "Não é um compromisso" and its "Desfazer" (PRD 0002 req. 51). Server actions are public
// endpoints: each checks the session and the input itself.

import { z } from "zod";
import { requireUser } from "@/server/auth/session";
import { hideEvent, unhideEvent, type HideResult } from "@/server/calendar/hide";
import { getDb } from "@/server/db";

const id = z.uuid();

export async function hideAgendaEvent(eventId: string): Promise<HideResult> {
  const user = await requireUser();
  const parsed = id.safeParse(eventId);
  if (!parsed.success) return { ok: false, reason: "not_found" };
  return hideEvent(getDb(), user.id, parsed.data);
}

export async function undoHideAgendaEvent(feedbackId: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsed = id.safeParse(feedbackId);
  if (!parsed.success) return { ok: false };
  return unhideEvent(getDb(), user.id, parsed.data);
}
