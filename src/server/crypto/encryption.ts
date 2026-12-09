// Encryption at rest for Google refresh/access tokens and LLM API keys (PRD req. 4, 60).
//
// AES-256-GCM, a fresh random 12-byte IV per value, stored as one string:
//     keyId:iv:tag:ciphertext        (the last three in base64)
// e.g. "k1:3q2+7w…:Zm9v…:YmFy…". GCM's tag makes any change to the stored value fail to
// decrypt instead of returning garbage.
//
// Every call takes a `context`, bound in as GCM associated data. Use the column and the
// owner, e.g. `google_accounts.refresh_token:${userId}`. A value copied into another
// user's row, or into another column, then fails to decrypt.
//
// Errors never contain the plaintext, the key, or the stored value.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getEnv } from "@/env";
import { createEnvKeyProvider, type KeyProvider } from "./key-provider";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export type DecryptionFailure =
  /** Not in keyId:iv:tag:ciphertext form. */
  | "MALFORMED"
  /** Encrypted with a key the provider no longer has. */
  | "UNKNOWN_KEY"
  /** Tampered with, wrong key, or wrong context. GCM can't tell these apart. */
  | "AUTH_FAILED";

export class DecryptionError extends Error {
  constructor(readonly reason: DecryptionFailure) {
    super(`Could not decrypt a stored secret (${reason}).`);
    this.name = "DecryptionError";
  }
}

type Parts = { keyId: string; iv: Buffer; tag: Buffer; ciphertext: Buffer };

function parse(stored: string): Parts {
  const parts = stored.split(":");
  if (parts.length !== 4) throw new DecryptionError("MALFORMED");
  const [keyId, ...encoded] = parts;
  if (!keyId || encoded.some((part) => !BASE64.test(part))) {
    throw new DecryptionError("MALFORMED");
  }
  const [iv, tag, ciphertext] = encoded.map((part) => Buffer.from(part, "base64"));
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new DecryptionError("MALFORMED");
  return { keyId, iv, tag, ciphertext };
}

function requireContext(context: string) {
  if (!context.trim())
    throw new Error("Encryption needs a context, e.g. `llm_connections.api_key:${userId}`.");
}

export type SecretBox = {
  encrypt(plaintext: string, context: string): Promise<string>;
  decrypt(stored: string, context: string): Promise<string>;
  /** True when `stored` uses an older key and should be encrypted again with the current one. */
  needsReencryption(stored: string): Promise<boolean>;
};

export function createSecretBox(provider: KeyProvider): SecretBox {
  return {
    async encrypt(plaintext, context) {
      requireContext(context);
      const { id, key } = await provider.currentKey();
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(Buffer.from(context, "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [id, iv, tag, ciphertext]
        .map((part) => (typeof part === "string" ? part : part.toString("base64")))
        .join(":");
    },

    async decrypt(stored, context) {
      requireContext(context);
      const { keyId, iv, tag, ciphertext } = parse(stored);
      const key = await provider.keyById(keyId);
      if (!key) throw new DecryptionError("UNKNOWN_KEY");
      try {
        const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      } catch {
        // Node's own message is generic, but don't pass it on: callers log errors.
        throw new DecryptionError("AUTH_FAILED");
      }
    },

    async needsReencryption(stored) {
      const { keyId } = parse(stored);
      return keyId !== (await provider.currentKey()).id;
    },
  };
}

let box: SecretBox | undefined;

/** The app's secret box, using the key from the environment. */
export function secrets(): SecretBox {
  box ??= createSecretBox(createEnvKeyProvider(getEnv()));
  return box;
}
