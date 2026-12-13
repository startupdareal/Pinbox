// Auth.js setup: Google sign-in only, database sessions, encrypted tokens (task 2.2).

import NextAuth, { type NextAuthConfig, type Session } from "next-auth";
import Google from "next-auth/providers/google";
import type { AdapterUser } from "next-auth/adapters";
import type { Env } from "@/env";
import { getEnv } from "@/env";
import type { PrismaClient } from "@/generated/prisma/client";
import { GMAIL_NOT_GRANTED, GMAIL_READONLY_SCOPE, hasGmailReadonly } from "@/lib/login-errors";
import { routes } from "@/lib/routes";
import { secrets, type SecretBox } from "../crypto/encryption";
import { getDb } from "../db";
import { enqueue } from "../jobs/queue";
import { scheduleUserJobs } from "../jobs/schedules";
import { recordGoogleConsent, grantKey } from "../funnel/server-events";
import { log } from "../log";
import { createPinboxAdapter, GOOGLE_PROVIDER, saveGoogleAccount } from "./adapter";

/** Exactly these scopes, and no others (PRD req. 2). Sign-in and Gmail on one consent screen. */
export { GMAIL_READONLY_SCOPE };
export const GOOGLE_SCOPES = ["openid", "email", "profile", GMAIL_READONLY_SCOPE] as const;

const DAY = 24 * 60 * 60;

/** What the browser gets: who is signed in. Never tokens or keys (PRD req. 4). */
export type PinboxSession = {
  expires: string;
  user: { id: string; email: string; name: string | null; image: string | null };
};

export function toPinboxSession(
  session: Pick<Session, "expires">,
  user: AdapterUser,
): PinboxSession {
  return {
    expires: session.expires,
    user: { id: user.id, email: user.email, name: user.name ?? null, image: user.image ?? null },
  };
}

const authLog = log.child({ module: "auth" });

export type AuthDeps = {
  /** Queues the 30-day Gmail import. Default: the pg-boss queue. */
  queueFirstSync: (userId: string) => Promise<unknown>;
  /**
   * After a sign-in when the import is already done (e.g. reconnecting after Google
   * revoked access, 4.7): make sure the schedules exist and sync now instead of waiting.
   */
  resumeSync: (userId: string) => Promise<unknown>;
  /**
   * The admin funnel's CONSENT_GRANTED and the Google grant behind the user cap (PRD 0006
   * req. 6, 20; D131). Default: the app's database. Optional, so tests can leave it out.
   */
  recordConsent?: (userId: string, googleSub: string) => Promise<unknown>;
};

const defaultAuthDeps: AuthDeps = {
  queueFirstSync: (userId) => enqueue("firstSync", { userId }),
  resumeSync: async (userId) => {
    await scheduleUserJobs(userId);
    await enqueue("historySync", { userId });
  },
  recordConsent: (userId, googleSub) =>
    recordGoogleConsent(getDb(), grantKey(getEnv()), userId, googleSub),
};

export function buildAuthConfig(
  env: Pick<Env, "AUTH_SECRET" | "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET">,
  db: Pick<PrismaClient, "user" | "session" | "googleAccount">,
  box: SecretBox,
  deps: AuthDeps = defaultAuthDeps,
): NextAuthConfig {
  return {
    secret: env.AUTH_SECRET,
    adapter: createPinboxAdapter(db, box),
    session: { strategy: "database", maxAge: 30 * DAY, updateAge: DAY },
    providers: [
      Google({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // PKCE stops stolen codes; state stops login CSRF (signing a user into someone else's
        // account). Auth.js uses only PKCE for OIDC by default.
        checks: ["pkce", "state"],
        authorization: {
          params: {
            scope: GOOGLE_SCOPES.join(" "),
            // A refresh token, so sync runs while the user is away.
            access_type: "offline",
            // Google sends a refresh token only with consent; ask every time so we always get one.
            prompt: "consent",
            // Don't add scopes granted to this client earlier: only these four.
            include_granted_scopes: "false",
          },
        },
      }),
    ],
    pages: { signIn: routes.login, error: routes.login },
    callbacks: {
      // Google lets people untick single permissions on the consent screen. Without
      // gmail.readonly Pinbox can't work: stop here, before any user or token is saved,
      // and explain on the login page (PRD req. 5).
      signIn: ({ account }) => {
        if (account?.provider === GOOGLE_PROVIDER && !hasGmailReadonly(account.scope)) {
          return `${routes.login}?error=${GMAIL_NOT_GRANTED}`;
        }
        return true;
      },
      // Database sessions call this with the user from our adapter.
      session: ({ session, user }) => toPinboxSession(session, user),
    },
    events: {
      // Auth.js stores tokens only on the first sign-in. Save them on every one, then
      // start the 30-day import if it has never finished (PRD req. 3, 9): for new users,
      // and for anyone whose first import didn't complete.
      async signIn({ user, account }) {
        if (account?.provider !== GOOGLE_PROVIDER || !user.id) return;
        const { firstSyncCompletedAt } = await saveGoogleAccount(db, box, user.id, account);
        try {
          // The admin funnel and Google's user cap (PRD 0006 req. 6, 20; D131).
          await deps.recordConsent?.(user.id, account.providerAccountId);
        } catch (error) {
          authLog.error("could not record the consent", { userId: user.id, err: error });
        }
        try {
          // The queues allow one sync per user at a time, so repeated sign-ins are safe.
          if (firstSyncCompletedAt) await deps.resumeSync(user.id);
          else await deps.queueFirstSync(user.id);
        } catch (error) {
          // Don't fail the sign-in over it: the next sign-in, or the scheduled sync, retries.
          authLog.error("could not queue a sync", { userId: user.id, err: error });
        }
      },
    },
    // Auth.js's own logs go through our logger, which redacts tokens.
    logger: {
      error: (error) => authLog.error("auth error", { err: error }),
      warn: (code) => authLog.warn("auth warning", { code }),
      debug: (message) => authLog.debug(`auth: ${message}`),
    },
  };
}

// Lazy config: env and database are read on the first request, not at build time.
export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  buildAuthConfig(getEnv(), getDb(), secrets()),
);
