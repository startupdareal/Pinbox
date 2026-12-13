// Auth.js database adapter for Pinbox (task 2.2).
//
// Differences from the stock Prisma adapter:
// - No Account table. The Google account row (google_accounts) is the Auth.js account, and
//   it stores OAuth tokens only encrypted (PRD req. 4). The id_token isn't stored at all.
// - Session tokens are stored as SHA-256 hashes. The browser's cookie holds the token; the
//   database never does, so a leaked sessions table can't be replayed as logins.
// - Only the "google" provider exists.

import { createHash } from "node:crypto";
import type { Account } from "next-auth";
import type { Adapter, AdapterSession, AdapterUser } from "next-auth/adapters";
import type { PrismaClient } from "@/generated/prisma/client";
import type { SecretBox } from "../crypto/encryption";

export const GOOGLE_PROVIDER = "google";

/** Encryption contexts: a token only decrypts in its own column, for its own user. */
export const tokenContext = {
  refresh: (userId: string) => `google_accounts.refresh_token:${userId}`,
  access: (userId: string) => `google_accounts.access_token:${userId}`,
};

type Db = Pick<PrismaClient, "user" | "session" | "googleAccount">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toAdapterUser(user: {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  emailVerified: Date | null;
}): AdapterUser {
  // Only these fields: nothing else from the row reaches Auth.js or the session.
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    emailVerified: user.emailVerified,
  };
}

/**
 * Saves the Google account and its tokens, encrypted. Called on the first sign-in
 * (linkAccount) and on every later one (the signIn event), because Auth.js doesn't
 * update tokens for returning users and Google sends a new refresh token each time.
 */
export async function saveGoogleAccount(
  db: Db,
  box: SecretBox,
  userId: string,
  account: Pick<
    Account,
    "provider" | "providerAccountId" | "refresh_token" | "access_token" | "expires_at" | "scope"
  >,
): Promise<{ firstSyncCompletedAt: Date | null }> {
  if (account.provider !== GOOGLE_PROVIDER) {
    throw new Error(`Unsupported sign-in provider: ${account.provider}`);
  }
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });

  const existing = await db.googleAccount.findUnique({
    where: { userId },
    select: { googleSub: true, status: true },
  });
  if (existing && existing.googleSub !== account.providerAccountId) {
    // One Gmail account per user (PRD §5). Never mix two inboxes in one user.
    throw new Error("This Pinbox user is linked to a different Google account.");
  }

  const refreshTokenEnc = account.refresh_token
    ? await box.encrypt(account.refresh_token, tokenContext.refresh(userId))
    : undefined;
  const accessTokenEnc = account.access_token
    ? await box.encrypt(account.access_token, tokenContext.access(userId))
    : undefined;
  const accessTokenExpiresAt =
    typeof account.expires_at === "number" ? new Date(account.expires_at * 1000) : null;
  const scope = account.scope ?? "";

  // Returns only the sync state the caller needs, never the token columns.
  return db.googleAccount.upsert({
    where: { userId },
    select: { firstSyncCompletedAt: true },
    create: {
      userId,
      googleSub: account.providerAccountId,
      email: user.email,
      refreshTokenEnc: refreshTokenEnc ?? null,
      accessTokenEnc: accessTokenEnc ?? null,
      accessTokenExpiresAt,
      scope,
      status: "ACTIVE",
      statusChangedAt: new Date(),
    },
    update: {
      email: user.email,
      // Google may omit the refresh token on some sign-ins: keep the one we have.
      ...(refreshTokenEnc ? { refreshTokenEnc } : {}),
      accessTokenEnc: accessTokenEnc ?? null,
      accessTokenExpiresAt,
      scope,
      status: "ACTIVE",
      // Only a real change moves the date (PRD 0006, D131).
      ...(existing?.status !== "ACTIVE" ? { statusChangedAt: new Date() } : {}),
    },
  });
}

export function createPinboxAdapter(db: Db, box: SecretBox): Adapter {
  return {
    async createUser(user) {
      const created = await db.user.create({
        data: {
          email: user.email,
          name: user.name ?? null,
          image: user.image ?? null,
          emailVerified: user.emailVerified ?? null,
          // Every user has a settings row with the PRD defaults (§4.8).
          settings: { create: {} },
        },
      });
      return toAdapterUser(created);
    },

    async getUser(id) {
      if (!UUID.test(id)) return null;
      const user = await db.user.findUnique({ where: { id } });
      return user ? toAdapterUser(user) : null;
    },

    async getUserByEmail(email) {
      const user = await db.user.findUnique({ where: { email } });
      return user ? toAdapterUser(user) : null;
    },

    async getUserByAccount({ provider, providerAccountId }) {
      if (provider !== GOOGLE_PROVIDER) return null;
      const account = await db.googleAccount.findUnique({
        where: { googleSub: providerAccountId },
        select: { user: true },
      });
      return account ? toAdapterUser(account.user) : null;
    },

    async updateUser({ id, name, email, image, emailVerified }) {
      const user = await db.user.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(email ? { email } : {}),
          ...(image !== undefined ? { image } : {}),
          ...(emailVerified !== undefined ? { emailVerified } : {}),
        },
      });
      return toAdapterUser(user);
    },

    async deleteUser(id) {
      await db.user.delete({ where: { id } });
    },

    async linkAccount(account) {
      await saveGoogleAccount(db, box, account.userId, account);
      // Return nothing: Auth.js doesn't need the account back, and it holds tokens.
    },

    async createSession({ sessionToken, userId, expires }) {
      await db.session.create({
        data: { sessionToken: hashSessionToken(sessionToken), userId, expires },
      });
      // Auth.js puts the returned token in the cookie: it must be the raw one.
      return { sessionToken, userId, expires };
    },

    async getSessionAndUser(sessionToken) {
      const found = await db.session.findUnique({
        where: { sessionToken: hashSessionToken(sessionToken) },
        include: { user: true },
      });
      if (!found) return null;
      const session: AdapterSession = {
        sessionToken,
        userId: found.userId,
        expires: found.expires,
      };
      return { session, user: toAdapterUser(found.user) };
    },

    async updateSession({ sessionToken, expires }) {
      const result = await db.session.updateMany({
        where: { sessionToken: hashSessionToken(sessionToken) },
        data: expires ? { expires } : {},
      });
      if (result.count === 0) return null;
      const found = await db.session.findUniqueOrThrow({
        where: { sessionToken: hashSessionToken(sessionToken) },
      });
      return { sessionToken, userId: found.userId, expires: found.expires };
    },

    async deleteSession(sessionToken) {
      await db.session.deleteMany({ where: { sessionToken: hashSessionToken(sessionToken) } });
    },
  };
}
