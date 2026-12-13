// A valid Google access token for a user, for Gmail sync (task 2.6).
//
// Access tokens last about an hour. This returns the stored one while it's fresh and
// otherwise trades the refresh token for a new one at Google's token endpoint, saving it
// encrypted. When Google refuses the refresh token for good (invalid_grant: the user
// revoked access, or the token expired), the account becomes NEEDS_RECONNECT, its tokens
// are cleared, and sync stops until the user signs in again (which reactivates it, 2.2).
//
// Tokens never appear in logs or error messages.

import type { PrismaClient } from "@/generated/prisma/client";
import { hasGmailReadonly } from "@/lib/login-errors";
import { getEnv } from "@/env";
import { DecryptionError, secrets, type SecretBox } from "../crypto/encryption";
import { getDb } from "../db";
import { log as rootLog, type Logger } from "../log";
import { tokenContext } from "./adapter";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Refresh this long before expiry, so a token never runs out mid-request. */
const EXPIRY_MARGIN_MS = 2 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export type ReconnectReason =
  /** No Google account row for this user. */
  | "NOT_CONNECTED"
  /** The user used "Desconectar Gmail". */
  | "DISCONNECTED"
  /** Google refused the refresh token, or it's missing, or Gmail access was removed. */
  | "NEEDS_RECONNECT";

/** The user must sign in with Google again. Sync should stop for this user. */
export class GoogleReconnectRequired extends Error {
  constructor(readonly reason: ReconnectReason) {
    super(`Google account needs to be reconnected (${reason}).`);
    this.name = "GoogleReconnectRequired";
  }
}

/** Google couldn't give a token right now. `retryable` says whether trying later may work. */
export class GoogleTokenError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GoogleTokenError";
  }
}

export type GoogleTokenDeps = {
  db: Pick<PrismaClient, "googleAccount">;
  box: SecretBox;
  fetch: typeof fetch;
  now: () => Date;
  clientId: string;
  clientSecret: string;
  log: Logger;
};

function defaultDeps(): GoogleTokenDeps {
  const env = getEnv();
  return {
    db: getDb(),
    box: secrets(),
    fetch: globalThis.fetch,
    now: () => new Date(),
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    log: rootLog.child({ module: "google-tokens" }),
  };
}

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
};

async function markNeedsReconnect(deps: GoogleTokenDeps, userId: string, why: string) {
  await deps.db.googleAccount.update({
    where: { userId },
    data: {
      status: "NEEDS_RECONNECT",
      // "Precisam reconectar há 7+ dias" in the admin area (PRD 0006 req. 17, D131).
      statusChangedAt: new Date(),
      refreshTokenEnc: null,
      accessTokenEnc: null,
      accessTokenExpiresAt: null,
    },
  });
  deps.log.warn("google account needs reconnect", { userId, why });
}

async function refresh(deps: GoogleTokenDeps, userId: string, refreshTokenEnc: string) {
  let refreshToken: string;
  try {
    refreshToken = await deps.box.decrypt(refreshTokenEnc, tokenContext.refresh(userId));
  } catch (error) {
    // Unreadable (e.g. its encryption key is gone): only a new sign-in gives a new one.
    if (!(error instanceof DecryptionError)) throw error;
    await markNeedsReconnect(deps, userId, `refresh token unreadable (${error.reason})`);
    throw new GoogleReconnectRequired("NEEDS_RECONNECT");
  }

  let response: Response;
  try {
    response = await deps.fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: deps.clientId,
        client_secret: deps.clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    // Network failure or timeout: Google may be fine in a minute.
    throw new GoogleTokenError(
      `Could not reach Google's token endpoint (${(error as Error).name}).`,
      true,
    );
  }

  const body = (await response.json().catch(() => ({}))) as TokenResponse;

  if (!response.ok) {
    // invalid_grant: refresh token revoked or expired. Only a new sign-in fixes it.
    if (body.error === "invalid_grant") {
      await markNeedsReconnect(deps, userId, "invalid_grant");
      throw new GoogleReconnectRequired("NEEDS_RECONNECT");
    }
    // 429 and 5xx are temporary. Anything else (e.g. invalid_client) is our configuration,
    // not the user's account: don't flag the account, and don't retry blindly.
    const retryable = response.status === 429 || response.status >= 500;
    deps.log.error("google token refresh failed", {
      userId,
      status: response.status,
      googleError: body.error,
    });
    throw new GoogleTokenError(
      `Google token refresh failed (${response.status} ${body.error ?? "unknown"}).`,
      retryable,
      response.status,
    );
  }

  if (!body.access_token) {
    throw new GoogleTokenError("Google's token response had no access token.", true);
  }
  // A refresh answer lists the scopes still granted. Without Gmail, Pinbox can't work.
  if (body.scope !== undefined && !hasGmailReadonly(body.scope)) {
    await markNeedsReconnect(deps, userId, "gmail scope removed");
    throw new GoogleReconnectRequired("NEEDS_RECONNECT");
  }

  const expiresAt = new Date(deps.now().getTime() + (body.expires_in ?? 3600) * 1000);
  await deps.db.googleAccount.update({
    where: { userId },
    data: {
      accessTokenEnc: await deps.box.encrypt(body.access_token, tokenContext.access(userId)),
      accessTokenExpiresAt: expiresAt,
      // Google rarely rotates refresh tokens; keep the new one when it does.
      ...(body.refresh_token
        ? {
            refreshTokenEnc: await deps.box.encrypt(
              body.refresh_token,
              tokenContext.refresh(userId),
            ),
          }
        : {}),
      ...(body.scope ? { scope: body.scope } : {}),
    },
  });
  deps.log.info("google access token refreshed", { userId, expiresAt });
  return body.access_token;
}

async function load(deps: GoogleTokenDeps, userId: string): Promise<string> {
  const account = await deps.db.googleAccount.findUnique({
    where: { userId },
    select: {
      status: true,
      accessTokenEnc: true,
      accessTokenExpiresAt: true,
      refreshTokenEnc: true,
    },
  });
  if (!account) throw new GoogleReconnectRequired("NOT_CONNECTED");
  if (account.status === "DISCONNECTED") throw new GoogleReconnectRequired("DISCONNECTED");
  if (account.status === "NEEDS_RECONNECT") throw new GoogleReconnectRequired("NEEDS_RECONNECT");

  const fresh =
    account.accessTokenEnc &&
    account.accessTokenExpiresAt &&
    account.accessTokenExpiresAt.getTime() - EXPIRY_MARGIN_MS > deps.now().getTime();
  if (fresh) {
    try {
      return await deps.box.decrypt(account.accessTokenEnc!, tokenContext.access(userId));
    } catch (error) {
      if (!(error instanceof DecryptionError)) throw error;
      // An unreadable access token is replaceable: fall through and refresh it.
      deps.log.warn("stored access token unreadable, refreshing", { userId, reason: error.reason });
    }
  }

  if (!account.refreshTokenEnc) {
    await markNeedsReconnect(deps, userId, "no refresh token");
    throw new GoogleReconnectRequired("NEEDS_RECONNECT");
  }
  return refresh(deps, userId, account.refreshTokenEnc);
}

// One refresh at a time per user in this process: parallel sync jobs share it.
const inFlight = new Map<string, Promise<string>>();

/**
 * A valid access token for the user's Gmail. Throws GoogleReconnectRequired when the user
 * must sign in again, and GoogleTokenError when Google can't answer right now.
 */
export function getGoogleAccessToken(
  userId: string,
  deps: GoogleTokenDeps = defaultDeps(),
): Promise<string> {
  const pending = inFlight.get(userId);
  if (pending) return pending;
  const promise = load(deps, userId).finally(() => inFlight.delete(userId));
  inFlight.set(userId, promise);
  return promise;
}
