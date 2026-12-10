// Pinbox only reads Gmail (PRD req. 8). Every Gmail request goes through
// assertReadOnlyGmailRequest before it is sent, and this file is the only place
// the Gmail API address may appear (tests/guards/gmail-readonly.test.ts checks both).

export const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

const base = new URL(GMAIL_API_BASE);
// Gmail message and thread ids are hex. Hex only, so "send" or "batchDelete"
// can never pass as an id.
const id = "[0-9A-Fa-f]+";

/** Read endpoints Pinbox uses, as paths after GMAIL_API_BASE. Nothing else is allowed. */
const ALLOWED_PATHS: readonly RegExp[] = [
  /^\/profile$/,
  /^\/threads$/,
  new RegExp(`^/threads/${id}$`),
  /^\/messages$/,
  new RegExp(`^/messages/${id}$`),
  /^\/history$/,
];

export class GmailWriteBlockedError extends Error {
  constructor(reason: string) {
    super(`Gmail request refused: ${reason}. Pinbox only reads Gmail.`);
    this.name = "GmailWriteBlockedError";
  }
}

/**
 * Throws unless this is a GET to one of the allowlisted read endpoints.
 * Returns the parsed URL so the caller sends exactly what was checked.
 */
export function assertReadOnlyGmailRequest(method: string, url: string | URL): URL {
  if (method !== "GET") throw new GmailWriteBlockedError(`method ${method} is not GET`);

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new GmailWriteBlockedError("the address is not a valid URL");
  }
  if (parsed.origin !== base.origin || parsed.username || parsed.password) {
    throw new GmailWriteBlockedError("the address is not the Gmail API");
  }
  if (!parsed.pathname.startsWith(`${base.pathname}/`)) {
    throw new GmailWriteBlockedError("the path is outside the user's mailbox");
  }
  const rest = parsed.pathname.slice(base.pathname.length);
  if (!ALLOWED_PATHS.some((allowed) => allowed.test(rest))) {
    // The path itself is not secret, but keep message ids out of logs anyway.
    throw new GmailWriteBlockedError("the path is not an allowed read endpoint");
  }
  return parsed;
}
