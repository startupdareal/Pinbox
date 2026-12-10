"use server";

// Server actions for the "Conexão com IA" card (task 3.7). Server actions are public
// endpoints: each one checks the session itself.

import { refresh } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { enqueue } from "@/server/jobs/queue";
import { saveConnection, testConnection, type ConnectionResult } from "@/server/llm/connection";
import { log } from "@/server/log";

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
