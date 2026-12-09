import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import { createPinboxAdapter, hashSessionToken, tokenContext } from "@/server/auth/adapter";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const box = createSecretBox(createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"));
const adapter = createPinboxAdapter(db, box);

const REFRESH = "1//0gFAKErefreshTOKEN-db-test";
const ACCESS = "ya29.FAKEaccessTOKEN-db-test";

beforeEach(() => resetTestDb(db));
afterAll(() => db.$disconnect());

async function signUp() {
  const user = await adapter.createUser!({
    id: "ignored",
    email: "ana@empresa.com.br",
    name: "Ana",
    image: null,
    emailVerified: null,
  });
  await adapter.linkAccount!({
    userId: user.id,
    type: "oidc",
    provider: "google",
    providerAccountId: "google-sub-db",
    refresh_token: REFRESH,
    access_token: ACCESS,
    expires_at: 1_800_000_000,
    scope: "openid email profile https://www.googleapis.com/auth/gmail.readonly",
  });
  return user;
}

describe("Pinbox adapter on Postgres", () => {
  it("creates the user with default settings and the Google account", async () => {
    const user = await signUp();
    const row = await db.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { settings: true, googleAccount: true },
    });
    expect(row.settings?.syncFrequency).toBe("HOURLY");
    expect(row.googleAccount).toMatchObject({ googleSub: "google-sub-db", status: "ACTIVE" });
  });

  it("keeps no plain token in any column of google_accounts", async () => {
    await signUp();
    // Read raw rows with SQL, past Prisma, exactly as a database dump would show them.
    const rows = await db.$queryRaw<Record<string, unknown>[]>`SELECT * FROM google_accounts`;
    const dump = JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(dump).not.toContain(REFRESH);
    expect(dump).not.toContain(ACCESS);

    const account = await db.googleAccount.findFirstOrThrow();
    expect(await box.decrypt(account.refreshTokenEnc!, tokenContext.refresh(account.userId))).toBe(
      REFRESH,
    );
  });

  it("stores session hashes, and finds sessions by the cookie's token", async () => {
    const user = await signUp();
    const raw = "raw-cookie-session-token";
    await adapter.createSession!({
      sessionToken: raw,
      userId: user.id,
      expires: new Date(Date.now() + 86_400_000),
    });

    const rows = await db.$queryRaw<
      { session_token: string }[]
    >`SELECT session_token FROM sessions`;
    expect(rows).toEqual([{ session_token: hashSessionToken(raw) }]);
    expect((await adapter.getSessionAndUser!(raw))?.user.email).toBe("ana@empresa.com.br");
  });

  it("signs a returning user in through the Google account id", async () => {
    const user = await signUp();
    const found = await adapter.getUserByAccount!({
      provider: "google",
      providerAccountId: "google-sub-db",
    });
    expect(found?.id).toBe(user.id);
  });
});
