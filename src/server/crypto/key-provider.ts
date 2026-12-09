// Where encryption keys come from. Encryption code only sees this interface, so a key
// management service (KMS, PRD §7) can replace the env key later without other changes
// (D17). Methods are async because a KMS call is.

import type { Env } from "@/env";

export type EncryptionKey = {
  /** Stored with every encrypted value, so old values still find their key after rotation. */
  id: string;
  /** 32 bytes for AES-256. */
  key: Buffer;
};

export interface KeyProvider {
  /** The key that encrypts new values. */
  currentKey(): Promise<EncryptionKey>;
  /** A key by id, to decrypt a stored value. Null when unknown. */
  keyById(id: string): Promise<Buffer | null>;
}

const KEY_ID = /^[a-z0-9-]{1,32}$/;

/**
 * A provider over a fixed set of keys. `currentId` encrypts; all of them decrypt.
 * To rotate: add the new key, make it current, keep the old one until a job has
 * re-encrypted every value that still uses it (see needsReencryption).
 */
export function createStaticKeyProvider(keys: EncryptionKey[], currentId: string): KeyProvider {
  const byId = new Map<string, Buffer>();
  for (const { id, key } of keys) {
    if (!KEY_ID.test(id)) throw new Error(`Invalid encryption key id: ${JSON.stringify(id)}`);
    if (key.length !== 32) throw new Error(`Encryption key ${id} must be 32 bytes.`);
    if (byId.has(id)) throw new Error(`Duplicate encryption key id: ${id}`);
    byId.set(id, Buffer.from(key)); // a copy, so callers can't change it later
  }
  const current = byId.get(currentId);
  if (!current) throw new Error(`The current encryption key ${currentId} isn't in the key set.`);

  return {
    currentKey: async () => ({ id: currentId, key: current }),
    keyById: async (id) => byId.get(id) ?? null,
  };
}

/** The local-development provider: one key from ENCRYPTION_KEY / ENCRYPTION_KEY_ID. */
export function createEnvKeyProvider(
  env: Pick<Env, "ENCRYPTION_KEY" | "ENCRYPTION_KEY_ID">,
): KeyProvider {
  return createStaticKeyProvider(
    [{ id: env.ENCRYPTION_KEY_ID, key: Buffer.from(env.ENCRYPTION_KEY, "base64") }],
    env.ENCRYPTION_KEY_ID,
  );
}
