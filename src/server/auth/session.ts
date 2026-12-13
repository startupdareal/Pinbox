// The real auth check (Next.js "data access layer"). Call requireUser() at the start of
// every page loader, server action and route handler that touches a user's data.
//
// The proxy (src/proxy.ts) only checks that a session cookie exists, and layouts don't
// re-run on navigation, so neither is a security boundary. This is.

import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { Session } from "next-auth";
import { cache } from "react";
import { routes } from "@/lib/routes";
import { recordActivity } from "../activity/record";
import { getDb } from "../db";
import { log } from "../log";
import { auth } from "./config";

export type SessionUser = Session["user"];

/**
 * The signed-in user, or null. Validated against the sessions table (database sessions),
 * once per request: React's cache() shares the result within one render.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  // Auth.js uses random values while reading the session. Under Cache Components that
  // must happen at request time, never in a prerendered shell: io() marks it so (and
  // resolves at once during a request).
  await io();
  const session = await auth();
  const user = session?.user?.id ? session.user : null;
  // Admin metrics (PRD 0006 req. 5, D135): a signed-in request makes the user active today.
  // After the response, so it never slows a page; best effort.
  if (user) {
    const userId = user.id;
    after(() =>
      recordActivity(getDb(), userId).catch((error: unknown) =>
        log.warn("could not record activity", { userId, err: error }),
      ),
    );
  }
  return user;
});

/** The signed-in user. Anyone else is sent to /entrar. For pages and server actions. */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const user = await getCurrentUser();
  if (!user) redirect(routes.login);
  return user;
});

/** For route handlers: a 401 instead of a redirect, since callers are scripts, not pages. */
export function unauthorized(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}
