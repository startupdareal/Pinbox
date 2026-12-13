import { randomBytes, randomUUID } from "node:crypto";
import type { AdapterAccount } from "next-auth/adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createSecretBox } from "../crypto/encryption";
import { createStaticKeyProvider } from "../crypto/key-provider";
import { createPinboxAdapter, hashSessionToken, saveGoogleAccount, tokenContext } from "./adapter";
import { buildAuthConfig, GOOGLE_SCOPES, toPinboxSession } from "./config";

// ─── An in-memory stand-in for the three Prisma delegates the adapter uses ─────
// It records every write, so tests can check that no plain token is ever stored.

type Row = Record<string, unknown>;

function fakeDb() {
  const users = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const accounts = new Map<string, Row>(); // by userId
  const writes: unknown[] = [];
  const record = <T>(value: T) => (writes.push(value), value);

  const userByWhere = (where: Row) =>
    where.id
      ? users.get(where.id as string)
      : [...users.values()].find((u) => u.email === where.email);

  const db = {
    user: {
      async create({ data }: { data: Row }) {
        record(data);
        const user = {
          id: randomUUID(),
          email: data.email,
          name: data.name ?? null,
          image: data.image ?? null,
          emailVerified: data.emailVerified ?? null,
          hasSettings: Boolean((data.settings as Row | undefined)?.create),
        };
        users.set(user.id, user);
        return user;
      },
      async findUnique({ where }: { where: Row }) {
        return userByWhere(where) ?? null;
      },
      async findUniqueOrThrow({ where }: { where: Row }) {
        const user = userByWhere(where);
        if (!user) throw new Error("not found");
        return user;
      },
      async update({ where, data }: { where: Row; data: Row }) {
        record(data);
        const user = { ...users.get(where.id as string)!, ...data };
        users.set(user.id as string, user);
        return user;
      },
      async delete({ where }: { where: Row }) {
        users.delete(where.id as string);
      },
    },
    session: {
      async create({ data }: { data: Row }) {
        record(data);
        sessions.set(data.sessionToken as string, { ...data });
        return data;
      },
      async findUnique({ where, include }: { where: Row; include?: Row }) {
        const session = sessions.get(where.sessionToken as string);
        if (!session) return null;
        return include?.user ? { ...session, user: users.get(session.userId as string) } : session;
      },
      async findUniqueOrThrow({ where }: { where: Row }) {
        return sessions.get(where.sessionToken as string)!;
      },
      async updateMany({ where, data }: { where: Row; data: Row }) {
        record(data);
        const session = sessions.get(where.sessionToken as string);
        if (!session) return { count: 0 };
        Object.assign(session, data);
        return { count: 1 };
      },
      async deleteMany({ where }: { where: Row }) {
        sessions.delete(where.sessionToken as string);
        return { count: 1 };
      },
    },
    googleAccount: {
      async findUnique({ where }: { where: Row }) {
        const account = where.userId
          ? accounts.get(where.userId as string)
          : [...accounts.values()].find((a) => a.googleSub === where.googleSub);
        if (!account) return null;
        return { ...account, user: users.get(account.userId as string) };
      },
      async upsert({ where, create, update }: { where: Row; create: Row; update: Row }) {
        const existing = accounts.get(where.userId as string);
        const next = existing ? { ...existing, ...record(update) } : record({ ...create });
        accounts.set(where.userId as string, next);
        return next;
      },
    },
  };
  return { db: db as unknown as PrismaClient, users, sessions, accounts, writes };
}

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));

const tokens = {
  refresh: "1//0gFAKErefreshTOKEN-first",
  refresh2: "1//0gFAKErefreshTOKEN-second",
  access: "ya29.FAKEaccessTOKEN-first",
  access2: "ya29.FAKEaccessTOKEN-second",
  id: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.FAKEsignature",
};

function googleAccount(userId: string, overrides: Partial<AdapterAccount> = {}): AdapterAccount {
  return {
    userId,
    type: "oidc",
    provider: "google",
    providerAccountId: "google-sub-123",
    refresh_token: tokens.refresh,
    access_token: tokens.access,
    id_token: tokens.id,
    expires_at: 1_800_000_000,
    scope: GOOGLE_SCOPES.join(" "),
    token_type: "bearer",
    ...overrides,
  };
}

let fake: ReturnType<typeof fakeDb>;
let adapter: ReturnType<typeof createPinboxAdapter>;

beforeEach(() => {
  fake = fakeDb();
  adapter = createPinboxAdapter(fake.db, box);
});

async function newUser(email = "ana@empresa.com.br") {
  return adapter.createUser!({
    id: "ignored",
    email,
    name: "Ana",
    image: null,
    emailVerified: null,
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("users", () => {
  it("creates a user with a settings row, and returns only Auth.js fields", async () => {
    const user = await newUser();
    expect(Object.keys(user).sort()).toEqual(["email", "emailVerified", "id", "image", "name"]);
    expect(fake.users.get(user.id)!.hasSettings).toBe(true);
  });

  it("finds users by id and email; ignores ids that aren't UUIDs", async () => {
    const user = await newUser();
    expect(await adapter.getUser!(user.id)).toMatchObject({ email: "ana@empresa.com.br" });
    expect(await adapter.getUserByEmail!("ana@empresa.com.br")).toMatchObject({ id: user.id });
    expect(await adapter.getUser!("not-a-uuid")).toBeNull();
  });
});

describe("Google account and tokens", () => {
  it("stores the refresh and access tokens encrypted, never in plain text", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));

    const row = fake.accounts.get(user.id)!;
    expect(row).toMatchObject({
      googleSub: "google-sub-123",
      email: "ana@empresa.com.br",
      scope: GOOGLE_SCOPES.join(" "),
      status: "ACTIVE",
      accessTokenExpiresAt: new Date(1_800_000_000 * 1000),
    });
    expect(row.refreshTokenEnc).toMatch(/^k1:/);
    expect(await box.decrypt(row.refreshTokenEnc as string, tokenContext.refresh(user.id))).toBe(
      tokens.refresh,
    );
    expect(await box.decrypt(row.accessTokenEnc as string, tokenContext.access(user.id))).toBe(
      tokens.access,
    );
  });

  it("never writes a plain token or the id_token anywhere", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));
    await saveGoogleAccount(fake.db, box, user.id, {
      ...googleAccount(user.id),
      refresh_token: tokens.refresh2,
      access_token: tokens.access2,
    });

    const written = JSON.stringify(fake.writes);
    for (const value of Object.values(tokens)) expect(written).not.toContain(value);
  });

  it("encrypts each token for its own user and column", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));
    const row = fake.accounts.get(user.id)!;
    await expect(
      box.decrypt(row.refreshTokenEnc as string, tokenContext.refresh(randomUUID())),
    ).rejects.toThrow();
    await expect(
      box.decrypt(row.refreshTokenEnc as string, tokenContext.access(user.id)),
    ).rejects.toThrow();
  });

  it("updates tokens on a later sign-in (Auth.js doesn't), keeping the refresh token if Google omits it", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));

    await saveGoogleAccount(fake.db, box, user.id, {
      ...googleAccount(user.id),
      refresh_token: undefined,
      access_token: tokens.access2,
    });
    let row = fake.accounts.get(user.id)!;
    expect(await box.decrypt(row.refreshTokenEnc as string, tokenContext.refresh(user.id))).toBe(
      tokens.refresh,
    );
    expect(await box.decrypt(row.accessTokenEnc as string, tokenContext.access(user.id))).toBe(
      tokens.access2,
    );

    await saveGoogleAccount(fake.db, box, user.id, {
      ...googleAccount(user.id),
      refresh_token: tokens.refresh2,
    });
    row = fake.accounts.get(user.id)!;
    expect(await box.decrypt(row.refreshTokenEnc as string, tokenContext.refresh(user.id))).toBe(
      tokens.refresh2,
    );
  });

  it("reactivates an account that needed reconnecting", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));
    fake.accounts.get(user.id)!.status = "NEEDS_RECONNECT";
    await saveGoogleAccount(fake.db, box, user.id, googleAccount(user.id));
    expect(fake.accounts.get(user.id)!.status).toBe("ACTIVE");
  });

  it("refuses to link a second, different Google account to the same user", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));
    await expect(
      saveGoogleAccount(
        fake.db,
        box,
        user.id,
        googleAccount(user.id, { providerAccountId: "other" }),
      ),
    ).rejects.toThrow("different Google account");
  });

  it("supports Google only", async () => {
    const user = await newUser();
    await expect(
      adapter.linkAccount!(googleAccount(user.id, { provider: "github" })),
    ).rejects.toThrow("Unsupported sign-in provider");
    expect(
      await adapter.getUserByAccount!({ provider: "github", providerAccountId: "google-sub-123" }),
    ).toBeNull();
  });

  it("finds the user by Google account id", async () => {
    const user = await newUser();
    await adapter.linkAccount!(googleAccount(user.id));
    expect(
      await adapter.getUserByAccount!({ provider: "google", providerAccountId: "google-sub-123" }),
    ).toMatchObject({ id: user.id });
  });
});

describe("sessions", () => {
  const expires = new Date("2027-01-08T12:00:00Z");

  it("stores only a hash of the session token, and returns the raw one for the cookie", async () => {
    const user = await newUser();
    const raw = "3f9c2a7e-raw-session-token";
    const created = await adapter.createSession!({ sessionToken: raw, userId: user.id, expires });

    expect(created.sessionToken).toBe(raw);
    expect([...fake.sessions.keys()]).toEqual([hashSessionToken(raw)]);
    expect(JSON.stringify(fake.writes)).not.toContain(raw);
  });

  it("finds the session from the cookie's raw token, but not from the stored hash", async () => {
    const user = await newUser();
    const raw = "cookie-token-abc";
    await adapter.createSession!({ sessionToken: raw, userId: user.id, expires });

    const found = await adapter.getSessionAndUser!(raw);
    expect(found?.user.id).toBe(user.id);
    expect(found?.session.sessionToken).toBe(raw);
    expect(await adapter.getSessionAndUser!(hashSessionToken(raw))).toBeNull();
  });

  it("updates and deletes sessions by raw token", async () => {
    const user = await newUser();
    await adapter.createSession!({ sessionToken: "t1", userId: user.id, expires });
    const later = new Date("2027-02-01T00:00:00Z");

    expect(await adapter.updateSession!({ sessionToken: "t1", expires: later })).toMatchObject({
      sessionToken: "t1",
      expires: later,
    });
    expect(await adapter.updateSession!({ sessionToken: "missing", expires: later })).toBeNull();

    await adapter.deleteSession!("t1");
    expect(await adapter.getSessionAndUser!("t1")).toBeNull();
  });
});

describe("Auth.js config", () => {
  const config = buildAuthConfig(
    {
      AUTH_SECRET: "s".repeat(40),
      GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "secret",
    },
    fakeDb().db,
    box,
  );

  it("asks Google for exactly openid, email, profile and gmail.readonly (PRD req. 2)", () => {
    const provider = config.providers[0] as unknown as {
      id: string;
      options: { authorization: { params: Record<string, string> } };
    };
    const params = provider.options.authorization.params;
    expect(provider.id).toBe("google");
    expect(params.scope.split(" ").sort()).toEqual(
      ["email", "https://www.googleapis.com/auth/gmail.readonly", "openid", "profile"].sort(),
    );
    expect(params.scope).not.toMatch(
      /gmail\.(modify|send|compose|insert|labels)|mail\.google\.com/,
    );
    expect(params).toMatchObject({
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
    });
  });

  it("checks both PKCE and state on the callback", () => {
    const provider = config.providers[0] as unknown as { options: { checks: string[] } };
    expect(provider.options.checks).toEqual(["pkce", "state"]);
  });

  describe("signIn event: first sync (PRD req. 3, 9)", () => {
    const env = {
      AUTH_SECRET: "s".repeat(40),
      GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "secret",
    };

    async function signInOnce(
      options: { completed?: boolean; queueFails?: boolean; consentFails?: boolean } = {},
    ) {
      const { db, accounts } = fakeDb();
      const queueFirstSync = vi.fn(async () => {
        if (options.queueFails) throw new Error("queue unreachable");
        return "job-1";
      });
      const resumeSync = vi.fn(async () => {
        if (options.queueFails) throw new Error("queue unreachable");
      });
      const recordConsent = vi.fn(async () => {
        if (options.consentFails) throw new Error("db unreachable");
      });
      const cfg = buildAuthConfig(env, db, box, { queueFirstSync, resumeSync, recordConsent });
      const user = await createPinboxAdapter(db, box).createUser!({
        id: "x",
        email: "ana@empresa.com.br",
        name: null,
        image: null,
        emailVerified: null,
      });
      if (options.completed) {
        await saveGoogleAccount(db, box, user.id, googleAccount(user.id));
        accounts.get(user.id)!.firstSyncCompletedAt = new Date("2026-12-01T00:00:00Z");
      }
      const event = cfg.events!.signIn! as (msg: unknown) => Promise<void>;
      await event({ user, account: googleAccount(user.id), isNewUser: !options.completed });
      return { queueFirstSync, resumeSync, recordConsent, user };
    }

    it("records the consent for the admin funnel and the user cap (PRD 0006, D131)", async () => {
      const { recordConsent, user } = await signInOnce();
      expect(recordConsent).toHaveBeenCalledWith(user.id, googleAccount(user.id).providerAccountId);
    });

    it("still signs the user in, and still syncs, when the consent can't be recorded", async () => {
      const { queueFirstSync } = await signInOnce({ consentFails: true });
      expect(queueFirstSync).toHaveBeenCalled();
    });

    it("queues the 30-day import for a new user", async () => {
      const { queueFirstSync, user } = await signInOnce();
      expect(queueFirstSync).toHaveBeenCalledWith(user.id);
    });

    it("doesn't queue it again once the first import has finished", async () => {
      const { queueFirstSync } = await signInOnce({ completed: true });
      expect(queueFirstSync).not.toHaveBeenCalled();
    });

    it("syncs right away when an imported account signs in again (reconnect, 4.7)", async () => {
      const { resumeSync, user } = await signInOnce({ completed: true });
      expect(resumeSync).toHaveBeenCalledWith(user.id);
    });

    it("still signs a returning user in when the queue is unreachable", async () => {
      await expect(signInOnce({ completed: true, queueFails: true })).resolves.toBeDefined();
    });

    it("still signs the user in when the queue is unreachable", async () => {
      await expect(signInOnce({ queueFails: true })).resolves.toBeDefined();
    });
  });

  describe("signIn callback (PRD req. 5)", () => {
    const signIn = config.callbacks!.signIn! as (params: {
      account: { provider: string; scope?: string } | null;
    }) => Promise<boolean | string> | boolean | string;

    it("lets a sign-in with gmail.readonly through", async () => {
      expect(
        await signIn({ account: { provider: "google", scope: GOOGLE_SCOPES.join(" ") } }),
      ).toBe(true);
    });

    it("stops a sign-in where the Gmail permission was unticked, before anything is saved", async () => {
      const fresh = fakeDb();
      const strict = buildAuthConfig(
        {
          AUTH_SECRET: "s".repeat(40),
          GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
          GOOGLE_CLIENT_SECRET: "secret",
        },
        fresh.db,
        box,
      );
      const result = await (strict.callbacks!.signIn as typeof signIn)({
        account: { provider: "google", scope: "openid email profile" },
      });
      expect(result).toBe("/entrar?error=GmailNotGranted");
      expect(fresh.writes).toEqual([]);
    });

    it("treats a missing scope as not granted", async () => {
      expect(await signIn({ account: { provider: "google" } })).toBe(
        "/entrar?error=GmailNotGranted",
      );
    });
  });

  it("uses database sessions and the pt-BR login page", () => {
    expect(config.session?.strategy).toBe("database");
    expect(config.pages).toEqual({ signIn: "/entrar", error: "/entrar" });
    expect(config.providers).toHaveLength(1);
  });

  it("sends the browser who is signed in, and nothing else (PRD req. 4)", () => {
    const session = toPinboxSession(
      { expires: "2027-01-08T12:00:00.000Z" },
      // Extra fields as a careless change might add them: they must not pass through.
      {
        id: "u1",
        email: "ana@empresa.com.br",
        name: "Ana",
        image: null,
        emailVerified: null,
        refreshTokenEnc: "k1:x:y:z",
        accessToken: tokens.access,
      } as never,
    );
    expect(session).toEqual({
      expires: "2027-01-08T12:00:00.000Z",
      user: { id: "u1", email: "ana@empresa.com.br", name: "Ana", image: null },
    });
  });
});
