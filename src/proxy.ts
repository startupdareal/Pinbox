// Optimistic sign-in check, before a page renders (Next 16 "proxy", formerly middleware).
//
// It only looks for the Auth.js session cookie: no database call, because the proxy runs
// on every request, prefetches included. A cookie can be expired or forged, so this is a
// convenience, not security: requireUser() (src/server/auth/session.ts) validates the
// session next to the data, in every page loader and server action.

//
// /admin is the one exception (PRD 0006 req. 2, D129): it reads the database once to turn
// anyone who isn't staff away with a 404, before anything renders. requireStaff() still
// checks again in every admin page and action.

import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_BASE, DEMO_BASE, routes } from "@/lib/routes";
import { isStaffSessionToken } from "@/server/admin/proxy-staff";

/** Auth.js's cookie names, plain on http://localhost and __Secure- on https. */
export const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/**
 * Pages anyone may open. Everything else matched below needs a session. The demo runs on
 * made-up data in the browser and never reads the database. The privacy page is linked
 * from the login page.
 */
const PUBLIC_PATHS = [routes.login, routes.privacy, DEMO_BASE];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIES.some((name) => Boolean(request.cookies.get(name)?.value));
}

/** A path no route matches (folders starting with "_" are private), so it renders the 404. */
export const NOT_FOUND_PATH = "/_nao-encontrado";

export function isAdminPath(pathname: string): boolean {
  return pathname === ADMIN_BASE || pathname.startsWith(`${ADMIN_BASE}/`);
}

function sessionToken(request: NextRequest): string | undefined {
  for (const name of SESSION_COOKIES) {
    const value = request.cookies.get(name)?.value;
    if (value) return value;
  }
  return undefined;
}

/** /admin: the page for staff, the same 404 for everyone else (no redirect, no 403). */
async function adminProxy(request: NextRequest): Promise<NextResponse> {
  const token = sessionToken(request);
  let staff = false;
  try {
    staff = token ? await isStaffSessionToken(token) : false;
  } catch {
    // A failed check never lets anyone in.
  }
  if (staff) return NextResponse.next();
  return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (isAdminPath(request.nextUrl.pathname)) return adminProxy(request);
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
