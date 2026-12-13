"use server";

// Server actions for Settings: the "Conexão com IA" card (task 3.7) and autosave (10.1).
// Server actions are public endpoints: each one checks the session itself.

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { DISCONNECTED_PARAM } from "@/lib/login-errors";
import { routes } from "@/lib/routes";
import { disconnectGmail } from "@/server/account/disconnect";
import { secrets } from "@/server/crypto/encryption";
import { getEnv } from "@/env";
import { grantKey } from "@/server/funnel/server-events";
import { requireUser } from "@/server/auth/session";
import { enqueue, getBoss } from "@/server/jobs/queue";
import { saveConnection, testConnection, type ConnectionResult } from "@/server/llm/connection";
import { log } from "@/server/log";
import { getDb } from "@/server/db";
import { rescheduleUser } from "@/server/jobs/schedules";
import { updateSettings } from "@/server/settings/update";
import { markAwaitingCandidates } from "@/server/awaiting/settings";
import { adoptBrowserTimeZone } from "@/server/settings/time-zone";
import { touchesSchedule } from "@/lib/settings";

function formInput(formData: FormData) {
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  return {
    provider: text("provider"),
    model: text("model"),
    baseUrl: text("baseUrl"),
    deployment: text("deployment"),
    apiKey: text("apiKey"),
  };
}

/** "Testar conexão": tests without saving. */
export async function testLlmConnection(formData: FormData): Promise<ConnectionResult> {
  const user = await requireUser();
  return testConnection(user.id, formInput(formData));
}

/** "Salvar conexão": tests, and saves only if the test passes. */
export async function saveLlmConnection(formData: FormData): Promise<ConnectionResult> {
  const user = await requireUser();
  const result = await saveConnection(user.id, formInput(formData));
  if (result.ok) {
    try {
      // 5.4: analyze every thread that waited for a working connection.
      await enqueue("analyzePending", { userId: user.id });
    } catch (error) {
      // The connection is saved; the next sync queues them anyway.
      log.error("could not queue pending threads", { userId: user.id, err: error });
    }
    // Re-render the page so the status chip and features list show the saved connection.
    refresh();
  }
  return result;
}

/** Autosave for every Settings field (req. 55). The screen shows "Salvo" when ok. */
export async function saveSettings(patch: unknown): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const result = await updateSettings(getDb(), user.id, patch);
  if (!result.ok) {
    log.warn("settings change refused", { userId: user.id });
    return { ok: false };
  }
  if (touchesSchedule(result.patch)) {
    try {
      // 10.4: the next sync and summary follow the new frequency, time or time zone.
      await rescheduleUser(user.id);
    } catch (error) {
      // Saved anyway: the worker rebuilds every schedule from Settings when it starts.
      log.error("could not update schedules", { userId: user.id, err: error });
    }
  }
  if (result.awaitingSwitchedOn) {
    try {
      // PRD 0005 D112: emails sent while the switch was off become post-its now.
      const marked = await markAwaitingCandidates(getDb(), user.id, user.email, new Date());
      if (marked > 0) await enqueue("analyzePending", { userId: user.id });
    } catch (error) {
      log.error("could not queue sent emails", { userId: user.id, err: error });
    }
  }
  if (result.widenedWindow) {
    try {
      // PRD 0002 req. 9: threads the wider window brings in are analysed now; the board
      // shows "Lendo N conversas…" meanwhile.
      await enqueue("analyzePending", { userId: user.id });
    } catch (error) {
      // Saved anyway: the next sync queues them.
      log.error("could not queue pending threads", { userId: user.id, err: error });
    }
  }
  refresh();
  return { ok: true };
}

/**
 * "Desconectar Gmail" (req. 51, D1): revokes access, stops sync, queues the deletion and
 * signs the user out everywhere, then opens the login page with a note saying so.
 */
export async function disconnectGmailAccount(): Promise<{ ok: false }> {
  const user = await requireUser();
  let ok = false;
  try {
    const result = await disconnectGmail(
      {
        db: getDb(),
        box: secrets(),
        grantKey: grantKey(getEnv()),
        boss: await getBoss(),
        fetch: globalThis.fetch,
        log: log.child({ module: "disconnect" }),
      },
      user.id,
    );
    ok = result.ok;
  } catch (error) {
    log.error("gmail disconnect failed", { userId: user.id, err: error });
  }
  if (!ok) return { ok: false };
  redirect(`${routes.login}?${DISCONNECTED_PARAM}=1`);
}

/**
 * The browser's time zone, sent once per visit (10.5). Saved only while the user has never
 * set one; then the schedules follow it.
 */
export async function saveBrowserTimeZone(timeZone: string): Promise<void> {
  const user = await requireUser();
  const result = await adoptBrowserTimeZone(getDb(), user.id, timeZone);
  if (result !== "adopted") return;
  log.info("time zone set from the browser", { userId: user.id });
  try {
    await rescheduleUser(user.id);
  } catch (error) {
    log.error("could not update schedules", { userId: user.id, err: error });
  }
  refresh();
}
