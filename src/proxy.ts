// Optimistic sign-in check, before a page renders (Next 16 "proxy", formerly middleware).
//
// It only looks for the Auth.js session cookie: no database call, because the proxy runs
// on every request, prefetches included. A cookie can be expired or forged, so this is a
// convenience, not security: requireUser() (src/server/auth/session.ts) validates the
// session next to the data, in every page loader and server action.

import { NextResponse, type NextRequest } from "next/server";
import { DEMO_BASE, routes } from "@/lib/routes";

/** Auth.js's cookie names, plain on http://localhost and __Secure- on https. */
export const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/**
 * Pages anyone may open. Everything else matched below needs a session. The demo runs on
 * made-up data in the browser and never reads the database.
 */
const PUBLIC_PATHS = [routes.login, DEMO_BASE];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIES.some((name) => Boolean(request.cookies.get(name)?.value));
}

export function proxy(request: NextRequest) {
  if (isPublicPath(request.nextUrl.pathname) || hasSessionCookie(request)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL(routes.login, request.url));
}

export const config = {
  // Not for Auth.js's own endpoints (/api/auth), other API routes (they answer 401
  // themselves), Next.js assets, or files such as favicon.ico.
  matcher: ["/((?!api/|_next/|.*\\.[a-zA-Z0-9]+$).*)"],
};
