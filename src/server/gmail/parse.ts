import type { GmailMessage, GmailMessagePart } from "./client";

// Turns a Gmail API message (format "full") into what Pinbox uses: headers, addresses,
// the best body part and attachment names (PRD req. 13: names only, never contents).
// The body is kept in memory for the LLM and never stored (PRD §7).

export type Address = { name: string | null; email: string };

export type MessageBody =
  { format: "plain"; text: string } | { format: "html"; html: string } | { format: "none" };

export type ParsedMessage = {
  gmailMessageId: string;
  gmailThreadId: string;
  sentAt: Date;
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  labelIds: string[];
  /** Sent by the user: has the SENT label or comes from the user's address (D11). */
  isFromUser: boolean;
  attachmentNames: string[];
  body: MessageBody;
};

// ---------------------------------------------------------------------------
// Headers

/** The first header with this name (case-insensitive), decoded, or undefined. */
export function headerValue(part: GmailMessagePart | undefined, name: string): string | undefined {
  const lower = name.toLowerCase();
  const value = part?.headers?.find((header) => header.name.toLowerCase() === lower)?.value;
  return value === undefined ? undefined : decodeEncodedWords(value);
}

/**
 * Decodes RFC 2047 encoded words (`=?UTF-8?B?…?=`, `=?ISO-8859-1?Q?…?=`). Gmail usually
 * decodes headers already; plain text passes through unchanged.
 */
export function decodeEncodedWords(value: string): string {
  return (
    value
      // Whitespace between two encoded words is not part of the text.
      .replace(/(\?=)\s+(=\?)/g, "$1$2")
      .replace(
        /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
        (whole, charset: string, enc: string, text: string) => {
          try {
            const bytes =
              enc.toUpperCase() === "B"
                ? Buffer.from(text, "base64")
                : Buffer.from(
                    text
                      .replace(/_/g, " ")
                      .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
                        String.fromCharCode(parseInt(hex, 16)),
                      ),
                    "latin1",
                  );
            return decodeBytes(bytes, charset.replace(/\*.*$/, ""));
          } catch {
            return whole;
          }
        },
      )
  );
}

/** Splits an address list on commas outside quotes and angle brackets. */
function splitAddresses(value: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  let angle = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === "\\" && quoted) {
      current += char + (value[++i] ?? "");
      continue;
    }
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === "<") angle++;
    else if (!quoted && char === ">") angle = Math.max(0, angle - 1);
    if ((char === "," || char === ";") && !quoted && angle === 0) {
      out.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  out.push(current);
  return out.map((item) => item.trim()).filter(Boolean);
}

const EMAIL = /[^\s<>"@]+@[^\s<>"@]+/;

/** Parses one address such as `"Ana Souza" <ana@empresa.com.br>` or `ana@empresa.com.br`. */
export function parseAddress(value: string): Address | null {
  const text = decodeEncodedWords(value).trim();
  const angled = /^(.*?)<([^<>]+)>\s*$/.exec(text);
  if (angled) {
    const email = angled[2].trim();
    if (!EMAIL.test(email)) return null;
    const name = angled[1]
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/\\(.)/g, "$1")
      .trim();
    return { name: name && name !== email ? name : null, email: email.toLowerCase() };
  }
  const bare = EMAIL.exec(text);
  if (!bare) return null;
  // `ana@empresa.com (Ana Souza)`: an old form some servers still send.
  const comment = /\(([^)]+)\)/.exec(text)?.[1]?.trim();
  return { name: comment || null, email: bare[0].toLowerCase() };
}

export function parseAddressList(value: string | undefined): Address[] {
  if (!value) return [];
  return splitAddresses(value)
    .map(parseAddress)
    .filter((address): address is Address => address !== null);
}

// ---------------------------------------------------------------------------
// MIME

function contentType(part: GmailMessagePart): { type: string; charset: string | undefined } {
  const header = headerValue(part, "Content-Type");
  const type = (part.mimeType ?? header?.split(";")[0] ?? "").trim().toLowerCase();
  const charset = header ? /charset\s*=\s*"?([^";\s]+)"?/i.exec(header)?.[1] : undefined;
  return { type, charset };
}

function isAttachment(part: GmailMessagePart): boolean {
  if (part.filename) return true;
  const disposition = headerValue(part, "Content-Disposition") ?? "";
  return /^\s*attachment/i.test(disposition);
}

/** An image shown inside the body (a logo in a signature, say), not a file the user sent. */
function isInlineImage(part: GmailMessagePart): boolean {
  const disposition = headerValue(part, "Content-Disposition") ?? "";
  return (
    contentType(part).type.startsWith("image/") &&
    (/^\s*inline/i.test(disposition) || (!disposition && !!headerValue(part, "Content-ID")))
  );
}

function decodeBytes(bytes: Buffer, charset: string | undefined): string {
  const label = (charset ?? "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    // Unknown charset label: UTF-8 is the best guess.
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Gmail sends part bodies as base64url, already free of transfer encoding. */
function partText(part: GmailMessagePart): string {
  const data = part.body?.data;
  if (!data) return "";
  return decodeBytes(Buffer.from(data, "base64url"), contentType(part).charset);
}

/**
 * Every part in the tree, depth first, in message order. Never goes inside an
 * attachment: an attached email (message/rfc822) has text parts of its own.
 */
function* walk(part: GmailMessagePart | undefined, root = part): Generator<GmailMessagePart> {
  if (!part) return;
  yield part;
  if (part !== root && isAttachment(part)) return;
  for (const child of part.parts ?? []) yield* walk(child, root);
}

/**
 * The message text: the first non-empty `text/plain` part, else the first `text/html`
 * part. Attachments (including attached .txt or .html files) are never read.
 */
export function extractBody(payload: GmailMessagePart | undefined): MessageBody {
  let html: string | undefined;
  for (const part of walk(payload)) {
    if (isAttachment(part)) continue;
    const { type } = contentType(part);
    if (type === "text/plain") {
      const text = partText(part);
      if (text.trim()) return { format: "plain", text };
    } else if (type === "text/html" && html === undefined) {
      const text = partText(part);
      if (text.trim()) html = text;
    }
  }
  return html === undefined ? { format: "none" } : { format: "html", html };
}

/** File names of real attachments, without inline images such as signature logos. */
export function attachmentNames(payload: GmailMessagePart | undefined): string[] {
  const names: string[] = [];
  for (const part of walk(payload)) {
    if (part === payload || !isAttachment(part) || isInlineImage(part)) continue;
    const name = part.filename ? decodeEncodedWords(part.filename).trim() : "";
    if (name) names.push(name);
  }
  return names;
}

// ---------------------------------------------------------------------------
// Message

function sentAt(message: GmailMessage): Date {
  // internalDate is when Gmail received it, in ms: more reliable than a sender's Date header.
  const internal = Number(message.internalDate);
  if (message.internalDate && Number.isFinite(internal)) return new Date(internal);
  const header = Date.parse(headerValue(message.payload, "Date") ?? "");
  return new Date(Number.isNaN(header) ? 0 : header);
}

/** Parses a message fetched with format "full". `userEmail` is the mailbox owner's address. */
export function parseMessage(message: GmailMessage, userEmail: string): ParsedMessage {
  const payload = message.payload;
  const from = parseAddressList(headerValue(payload, "From"))[0] ?? { name: null, email: "" };
  const labelIds = message.labelIds ?? [];
  return {
    gmailMessageId: message.id,
    gmailThreadId: message.threadId,
    sentAt: sentAt(message),
    from,
    to: parseAddressList(headerValue(payload, "To")),
    cc: parseAddressList(headerValue(payload, "Cc")),
    subject: (headerValue(payload, "Subject") ?? "").replace(/\s+/g, " ").trim(),
    labelIds,
    isFromUser:
      labelIds.includes("SENT") ||
      (from.email !== "" && from.email === userEmail.trim().toLowerCase()),
    attachmentNames: attachmentNames(payload),
    body: extractBody(payload),
  };
}
