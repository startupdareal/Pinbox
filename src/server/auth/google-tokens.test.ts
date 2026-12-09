import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createSecretBox } from "../crypto/encryption";
import { createStaticKeyProvider } from "../crypto/key-provider";
import { createLogger } from "../log";
import { tokenContext } from "./adapter";
import {
  getGoogleAccessToken,
  GOOGLE_TOKEN_URL,
  GoogleReconnectRequired,
  GoogleTokenError,
  type GoogleTokenDeps,
} from "./google-tokens";

const USER = "0193a000-0000-7000-8000-000000000001";
const NOW = new Date("2026-12-09T12:00:00Z");
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const otherBox = createSecretBox(
  createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"),
);

const secrets = {
  refresh: "1//0gFAKErefreshTOKEN-stored",
  access: "ya29.FAKEaccess-stored",
  newAccess: "ya29.FAKEaccess-new",
  newRefresh: "1//0gFAKErefreshTOKEN-rotated",
  clientSecret: "GOCSPX-FAKEclientSECRET",
};
const FULL_SCOPE =
  "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/gmail.readonly";

type Account = {
  status: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED";
  accessTokenEnc: string | null;
  accessTokenExpiresAt: Date | null;
  refreshTokenEnc: string | null;
  scope?: string;
};

let account: Account | null;
let writes: Record<string, unknown>[];
let logLines: string[];

async function storedAccount(overrides: Partial<Account> = {}): Promise<Account> {
  return {
    status: "ACTIVE",
    accessTokenEnc: await box.encrypt(secrets.access, tokenContext.access(USER)),
    accessTokenExpiresAt: new Date(NOW.getTime() + 30 * 60_000),
    refreshTokenEnc: await box.encrypt(secrets.refresh, tokenContext.refresh(USER)),
    ...overrides,
  };
}

function googleResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deps(fetchImpl: GoogleTokenDeps["fetch"]): GoogleTokenDeps {
  const db = {
    googleAccount: {
      findUnique: vi.fn(async () => (account ? { ...account } : null)),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        account = { ...account!, ...(data as Partial<Account>) };
        return account;
      }),
    },
  } as unknown as Pick<PrismaClient, "googleAccount">;
  return {
    db,
    box,
    fetch: fetchImpl,
    now: () => NOW,
    clientId: "client-id.apps.googleusercontent.com",
    clientSecret: secrets.clientSecret,
    log: createLogger({
      level: "debug",
      sink: (line: string) => void logLines.push(line),
    }),
  };
}

const okRefresh = (extra: Record<string, unknown> = {}) =>
  vi.fn(async () =>
    googleResponse(200, {
      access_token: secrets.newAccess,
      expires_in: 3599,
      scope: FULL_SCOPE,
      token_type: "Bearer",
      ...extra,
    }),
  );

beforeEach(async () => {
  account = await storedAccount();
  writes = [];
  logLines = [];
});

describe("getGoogleAccessToken", () => {
  it("returns the stored token while it's fresh, without calling Google", async () => {
    const fetch = okRefresh();
    expect(await getGoogleAccessToken(USER, deps(fetch))).toBe(secrets.access);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refreshes a token that expires within two minutes", async () => {
    account = await storedAccount({ accessTokenExpiresAt: new Date(NOW.getTime() + 60_000) });
    const fetch = okRefresh();
    expect(await getGoogleAccessToken(USER, deps(fetch))).toBe(secrets.newAccess);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("asks Google's token endpoint with the refresh token as a form post", async () => {
    account = await storedAccount({ accessTokenEnc: null, accessTokenExpiresAt: null });
    const fetch = okRefresh();
    await getGoogleAccessToken(USER, deps(fetch));

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/x-www-form-urlencoded" });
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      client_id: "client-id.apps.googleusercontent.com",
      client_secret: secrets.clientSecret,
      grant_type: "refresh_token",
      refresh_token: secrets.refresh,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("saves the new token encrypted, with its expiry", async () => {
    account = await storedAccount({ accessTokenExpiresAt: new Date(NOW.getTime() - 1) });
    await getGoogleAccessToken(USER, deps(okRefresh()));

    expect(account!.accessTokenExpiresAt).toEqual(new Date(NOW.getTime() + 3599 * 1000));
    expect(await box.decrypt(account!.accessTokenEnc!, tokenContext.access(USER))).toBe(
      secrets.newAccess,
    );
    expect(JSON.stringify(writes)).not.toContain(secrets.newAccess);
  });

  it("keeps a rotated refresh token, encrypted", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    await getGoogleAccessToken(USER, deps(okRefresh({ refresh_token: secrets.newRefresh })));
    expect(await box.decrypt(account!.refreshTokenEnc!, tokenContext.refresh(USER))).toBe(
      secrets.newRefresh,
    );
    expect(JSON.stringify(writes)).not.toContain(secrets.newRefresh);
  });

  it("shares one refresh between parallel callers", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    const fetch = okRefresh();
    const d = deps(fetch);
    const tokens = await Promise.all([
      getGoogleAccessToken(USER, d),
      getGoogleAccessToken(USER, d),
      getGoogleAccessToken(USER, d),
    ]);
    expect(tokens).toEqual([secrets.newAccess, secrets.newAccess, secrets.newAccess]);
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("when the user must sign in again", () => {
  it("marks the account NEEDS_RECONNECT on invalid_grant and clears its tokens", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    const fetch = vi.fn(async () =>
      googleResponse(400, {
        error: "invalid_grant",
        error_description: "Token has been expired or revoked.",
      }),
    );

    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toThrow(GoogleReconnectRequired);
    expect(account).toMatchObject({
      status: "NEEDS_RECONNECT",
      refreshTokenEnc: null,
      accessTokenEnc: null,
      accessTokenExpiresAt: null,
    });
  });

  it("flags the account when a refresh shows Gmail access was removed", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    const fetch = okRefresh({ scope: "openid https://www.googleapis.com/auth/userinfo.email" });
    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toThrow(GoogleReconnectRequired);
    expect(account!.status).toBe("NEEDS_RECONNECT");
  });

  it("flags the account when there is no refresh token to use", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null, refreshTokenEnc: null });
    const fetch = okRefresh();
    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toThrow(GoogleReconnectRequired);
    expect(fetch).not.toHaveBeenCalled();
    expect(account!.status).toBe("NEEDS_RECONNECT");
  });

  it("flags the account when the refresh token can't be decrypted", async () => {
    account = await storedAccount({
      accessTokenExpiresAt: null,
      refreshTokenEnc: await otherBox.encrypt(secrets.refresh, tokenContext.refresh(USER)),
    });
    const fetch = okRefresh();
    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toThrow(GoogleReconnectRequired);
    expect(fetch).not.toHaveBeenCalled();
    expect(account!.status).toBe("NEEDS_RECONNECT");
  });

  it.each([
    ["NEEDS_RECONNECT", "NEEDS_RECONNECT"],
    ["DISCONNECTED", "DISCONNECTED"],
  ] as const)("doesn't call Google for an account that is %s", async (status, reason) => {
    account = await storedAccount({ status });
    const fetch = okRefresh();
    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toMatchObject({ reason });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a user with no Google account as NOT_CONNECTED", async () => {
    account = null;
    await expect(getGoogleAccessToken(USER, deps(okRefresh()))).rejects.toMatchObject({
      reason: "NOT_CONNECTED",
    });
  });
});

describe("when Google can't answer right now", () => {
  it.each([
    [500, true],
    [503, true],
    [429, true],
    [401, false], // invalid_client: our configuration, not the user's account
  ])("HTTP %i → GoogleTokenError, retryable: %s, account untouched", async (status, retryable) => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    const fetch = vi.fn(async () =>
      googleResponse(status, { error: status === 401 ? "invalid_client" : "backend_error" }),
    );

    const error = await getGoogleAccessToken(USER, deps(fetch)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleTokenError);
    expect(error).toMatchObject({ retryable, status });
    expect(account!.status).toBe("ACTIVE");
    expect(writes).toEqual([]);
  });

  it("treats a network failure as retryable", async () => {
    account = await storedAccount({ accessTokenExpiresAt: null });
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(getGoogleAccessToken(USER, deps(fetch))).rejects.toMatchObject({
      name: "GoogleTokenError",
      retryable: true,
    });
    expect(account!.status).toBe("ACTIVE");
  });

  it("refreshes instead of failing when the stored access token is unreadable", async () => {
    account = await storedAccount({
      accessTokenEnc: await otherBox.encrypt(secrets.access, tokenContext.access(USER)),
    });
    expect(await getGoogleAccessToken(USER, deps(okRefresh()))).toBe(secrets.newAccess);
  });
});

describe("secrecy", () => {
  it("never puts a token or the client secret in logs or error messages", async () => {
    const outcomes: unknown[] = [];
    for (const fetch of [
      okRefresh({ refresh_token: secrets.newRefresh }),
      vi.fn(async () => googleResponse(400, { error: "invalid_grant" })),
      vi.fn(async () => googleResponse(500, { error: "backend_error" })),
    ]) {
      account = await storedAccount({ accessTokenExpiresAt: null });
      outcomes.push(await getGoogleAccessToken(USER, deps(fetch)).catch((e: unknown) => e));
    }
    const text = [
      ...logLines,
      ...outcomes.filter((o) => o instanceof Error).map((e) => `${(e as Error).message}`),
    ].join("\n");
    for (const value of [
      secrets.refresh,
      secrets.newRefresh,
      secrets.access,
      secrets.newAccess,
      secrets.clientSecret,
    ]) {
      expect(text).not.toContain(value);
    }
    expect(logLines.length).toBeGreaterThan(0);
  });
});
