import { createDecipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSecretBox, DecryptionError, type DecryptionFailure } from "./encryption";
import { createEnvKeyProvider, createStaticKeyProvider } from "./key-provider";

const key1 = { id: "k1", key: randomBytes(32) };
const key2 = { id: "k2", key: randomBytes(32) };
const box = createSecretBox(createStaticKeyProvider([key1], "k1"));

const CONTEXT = "google_accounts.refresh_token:user-1";
const SECRET = "1//0gFAKErefreshTOKENvalue-abcdefghij";

async function failureOf(promise: Promise<unknown>): Promise<DecryptionFailure> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DecryptionError);
    return (error as DecryptionError).reason;
  }
  throw new Error("expected decryption to fail");
}

/** Replaces one base64 part of a stored value with a modified copy. */
function tamper(stored: string, index: 1 | 2 | 3): string {
  const parts = stored.split(":");
  const bytes = Buffer.from(parts[index], "base64");
  bytes[0] ^= 0x01;
  parts[index] = bytes.toString("base64");
  return parts.join(":");
}

describe("encrypt and decrypt", () => {
  it.each([
    ["a refresh token", SECRET],
    ["an API key", "sk-ant-api03-FAKEkeyVALUE1234567890"],
    ["an empty string", ""],
    ["non-ASCII text", "Ação: São Paulo — 🔒"],
    ["a long value", "x".repeat(10_000)],
  ])("round-trips %s", async (_, plaintext) => {
    const stored = await box.encrypt(plaintext, CONTEXT);
    expect(await box.decrypt(stored, CONTEXT)).toBe(plaintext);
  });

  it("stores keyId:iv:tag:ciphertext, with a 12-byte IV and 16-byte tag", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    const [keyId, iv, tag, ciphertext] = stored.split(":");
    expect(keyId).toBe("k1");
    expect(Buffer.from(iv, "base64")).toHaveLength(12);
    expect(Buffer.from(tag, "base64")).toHaveLength(16);
    expect(Buffer.from(ciphertext, "base64")).toHaveLength(Buffer.byteLength(SECRET));
    expect(stored).not.toContain(SECRET);
  });

  it("uses a fresh IV every time, so equal secrets look different", async () => {
    const a = await box.encrypt(SECRET, CONTEXT);
    const b = await box.encrypt(SECRET, CONTEXT);
    expect(a).not.toBe(b);
    expect(a.split(":")[1]).not.toBe(b.split(":")[1]);
  });

  it("is standard AES-256-GCM: plain node:crypto can decrypt it", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    const [, iv, tag, ciphertext] = stored.split(":").map((p) => Buffer.from(p, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key1.key, iv);
    decipher.setAAD(Buffer.from(CONTEXT));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString();
    expect(plain).toBe(SECRET);
  });
});

describe("tampering and misuse fail", () => {
  it.each([
    ["the IV", 1],
    ["the tag", 2],
    ["the ciphertext", 3],
  ] as const)("a changed %s fails authentication", async (_, index) => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    expect(await failureOf(box.decrypt(tamper(stored, index), CONTEXT))).toBe("AUTH_FAILED");
  });

  it("a value moved to another user's row fails (context mismatch)", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    const otherUser = "google_accounts.refresh_token:user-2";
    expect(await failureOf(box.decrypt(stored, otherUser))).toBe("AUTH_FAILED");
  });

  it("a value moved to another column fails (context mismatch)", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    expect(await failureOf(box.decrypt(stored, "llm_connections.api_key:user-1"))).toBe(
      "AUTH_FAILED",
    );
  });

  it("the right key id with the wrong key bytes fails", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    const impostor = createSecretBox(
      createStaticKeyProvider([{ id: "k1", key: randomBytes(32) }], "k1"),
    );
    expect(await failureOf(impostor.decrypt(stored, CONTEXT))).toBe("AUTH_FAILED");
  });

  it("an unknown key id fails as UNKNOWN_KEY", async () => {
    const stored = await createSecretBox(createStaticKeyProvider([key2], "k2")).encrypt(
      SECRET,
      CONTEXT,
    );
    expect(await failureOf(box.decrypt(stored, CONTEXT))).toBe("UNKNOWN_KEY");
  });

  it.each([
    ["an empty string", ""],
    ["a plaintext token", SECRET],
    ["too few parts", "k1:aaaa:bbbb"],
    ["too many parts", "k1:a:b:c:d"],
    ["no key id", ":AAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAA==:AA=="],
    ["invalid base64", "k1:not base64!:AAAAAAAAAAAAAAAAAAAAAA==:AA=="],
    ["a short IV", "k1:AAAA:AAAAAAAAAAAAAAAAAAAAAA==:AA=="],
  ])("%s fails as MALFORMED", async (_, stored) => {
    expect(await failureOf(box.decrypt(stored, CONTEXT))).toBe("MALFORMED");
  });

  it("requires a context", async () => {
    await expect(box.encrypt(SECRET, "")).rejects.toThrow("needs a context");
    await expect(box.decrypt("k1:a:b:c", "  ")).rejects.toThrow("needs a context");
  });

  it("never puts the secret, key or stored value in the error", async () => {
    const stored = await box.encrypt(SECRET, CONTEXT);
    try {
      await box.decrypt(tamper(stored, 3), "wrong");
    } catch (error) {
      const text = `${(error as Error).message} ${(error as Error).stack}`;
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(stored.split(":")[3]);
      expect(text).not.toContain(key1.key.toString("base64"));
      return;
    }
    throw new Error("expected decryption to fail");
  });
});

describe("key rotation", () => {
  it("decrypts old values after a new key becomes current, and flags them", async () => {
    const oldValue = await box.encrypt(SECRET, CONTEXT);
    const rotated = createSecretBox(createStaticKeyProvider([key1, key2], "k2"));

    expect(await rotated.decrypt(oldValue, CONTEXT)).toBe(SECRET);
    expect(await rotated.needsReencryption(oldValue)).toBe(true);

    const newValue = await rotated.encrypt(SECRET, CONTEXT);
    expect(newValue.startsWith("k2:")).toBe(true);
    expect(await rotated.needsReencryption(newValue)).toBe(false);
  });
});

describe("key providers", () => {
  it("reads the env key", async () => {
    const raw = randomBytes(32);
    const provider = createEnvKeyProvider({
      ENCRYPTION_KEY: raw.toString("base64"),
      ENCRYPTION_KEY_ID: "local-1",
    });
    const current = await provider.currentKey();
    expect(current.id).toBe("local-1");
    expect(current.key.equals(raw)).toBe(true);
  });

  it("rejects bad key sets", () => {
    expect(() => createStaticKeyProvider([{ id: "k1", key: randomBytes(16) }], "k1")).toThrow(
      "32 bytes",
    );
    expect(() => createStaticKeyProvider([{ id: "K 1", key: randomBytes(32) }], "K 1")).toThrow(
      "Invalid encryption key id",
    );
    expect(() => createStaticKeyProvider([key1, key1], "k1")).toThrow("Duplicate");
    expect(() => createStaticKeyProvider([key1], "k9")).toThrow("isn't in the key set");
  });

  it("copies the key, so changing the caller's buffer later has no effect", async () => {
    const raw = randomBytes(32);
    const provider = createStaticKeyProvider([{ id: "k1", key: raw }], "k1");
    const original = Buffer.from(raw);
    raw.fill(0);
    expect((await provider.currentKey()).key.equals(original)).toBe(true);
  });
});
