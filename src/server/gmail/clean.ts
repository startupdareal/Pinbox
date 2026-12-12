import { charCount } from "../notes/chars";
import { compile } from "html-to-text";
import type { Address, MessageBody, ParsedMessage } from "./parse";

// Prepares message text for the LLM (PRD req. 12): HTML to text, quoted replies and
// signatures removed, and a thread trimmed to the token budget by dropping the oldest
// messages first. Works in memory only; nothing here is stored or logged.

/** Decision D19: tokens for one thread's text sent to the LLM. */
export const THREAD_TOKEN_BUDGET = 12_000;
/** Decision D19: no single message may take more than this; the rest is cut. */
export const MESSAGE_TOKEN_CAP = 4_000;
/** Rough characters per token. Low on purpose (Portuguese and markup run denser than English). */
const CHARS_PER_TOKEN = 3;
/** Bounds the HTML parser's work on huge newsletters. */
const MAX_HTML_CHARS = 1_000_000;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

// ---------------------------------------------------------------------------
// HTML

/** Where clients start the quoted earlier message in HTML replies. */
const HTML_QUOTE_MARKERS: readonly RegExp[] = [
  /<div[^>]*class="[^"]*\bgmail_quote\b/i, // Gmail
  /<blockquote[^>]*type="cite"/i, // Apple Mail, Thunderbird
  /<div[^>]*id="appendonsend"/i, // Outlook
  /<div[^>]*id="divRplyFwdMsg"/i, // Outlook
  /<hr[^>]*id="stopSpelling"/i, // old Outlook
  /<div[^>]*class="[^"]*\byahoo_quoted\b/i, // Yahoo
  /<div[^>]*style="[^"]*border-top:\s*solid\s+#[0-9a-f]{6}\s+1\.0pt/i, // Outlook desktop
];

const FORWARD_LINE =
  /^\s*(-{3,}\s*(forwarded message|mensagem encaminhada|mensagem reencaminhada)|begin forwarded message:|início da mensagem (re)?encaminhada:)/i;
const FORWARD_ANYWHERE =
  /forwarded message|mensagem encaminhada|mensagem reencaminhada|begin forwarded message|início da mensagem (re)?encaminhada/i;

/**
 * Cuts the HTML where the quoted earlier message starts. A forwarded message is kept:
 * Gmail wraps it in the same `gmail_quote` block, but it's the substance of the email.
 */
export function cutHtmlQuote(html: string): string {
  let cut = html.length;
  for (const marker of HTML_QUOTE_MARKERS) {
    const match = marker.exec(html);
    if (!match || match.index >= cut) continue;
    const after = html.slice(match.index, match.index + 800).replace(/<[^>]*>/g, " ");
    if (FORWARD_ANYWHERE.test(after)) continue;
    cut = match.index;
  }
  return html.slice(0, cut);
}

const skip = (selector: string) => ({ selector, format: "skip" });
const keepCase = (selector: string) => ({ selector, options: { uppercase: false } });

/** Compiled once: html-to-text's option parsing is the slow part. */
const toText = compile({
  wordwrap: false,
  selectors: [
    { selector: "a", options: { ignoreHref: true } },
    skip("img"),
    skip("head"),
    skip("style"),
    skip("script"),
    skip("title"),
    // Hidden preview text that newsletters put before the visible content.
    skip("[style*='display:none']"),
    skip("[style*='display: none']"),
    skip("div.gmail_signature"),
    skip("[data-smartmail=gmail_signature]"),
    skip("#Signature"), // Outlook
    skip("blockquote[type=cite]"),
    // Table cells on their own lines, so "Fone" and "R$ 59" don't run together.
    { selector: "td", format: "block" },
    { selector: "th", format: "block" },
    ...["h1", "h2", "h3", "h4", "h5", "h6"].map(keepCase),
  ],
});

export function htmlToText(html: string): string {
  return toText(cutHtmlQuote(html).slice(0, MAX_HTML_CHARS)).trim();
}

// ---------------------------------------------------------------------------
// Quoted replies

/** "On Mon, 1 Dec 2026, Ana <ana@x.com> wrote:" and its pt-BR, es and fr forms. */
const REPLY_HEADER =
  /^\s*(on\s.+\swrote:|em\s.+\sescreveu:|el\s.+\sescribió:|le\s.+\sa écrit\s?:)\s*$/i;
const ORIGINAL_MESSAGE = /^\s*-{2,}\s*(original message|mensagem original)\s*-{2,}\s*$/i;
const OUTLOOK_FROM = /^\s*\*?(from|de):\*?\s+\S/i;
const OUTLOOK_SENT = /^\s*\*?(sent|date|enviado|enviada|enviada em|enviado em|data):\*?\s+\S/i;
const UNDERSCORES = /^\s*_{20,}\s*$/;

function isOutlookHeader(lines: string[], i: number): boolean {
  if (!OUTLOOK_FROM.test(lines[i])) return false;
  return lines.slice(i + 1, i + 5).some((line) => OUTLOOK_SENT.test(line));
}

/**
 * Removes the quoted earlier message: everything from the reply header ("On … wrote:",
 * "Em … escreveu:", Outlook's From/Sent block…) down, and any remaining "> " lines.
 * Stops looking at a forward marker: forwarded content is kept.
 */
export function stripQuotedReply(text: string): string {
  const lines = text.split(/\r?\n/);
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FORWARD_LINE.test(line)) break;
    const joined = `${line} ${lines[i + 1] ?? ""}`; // Gmail wraps long reply headers.
    if (
      REPLY_HEADER.test(line) ||
      (/^\s*(on|em|el|le)\s/i.test(line) && REPLY_HEADER.test(joined)) ||
      ORIGINAL_MESSAGE.test(line) ||
      isOutlookHeader(lines, i) ||
      (UNDERSCORES.test(line) && lines.slice(i + 1, i + 3).some((l) => OUTLOOK_FROM.test(l)))
    ) {
      cut = i;
      break;
    }
  }
  const kept = lines.slice(0, cut).filter((line) => !/^\s*>/.test(line));
  // A reply written only inline between quotes would lose everything: keep it as it was.
  return kept.join("\n").trim() ? kept.join("\n") : lines.slice(0, cut).join("\n");
}

// ---------------------------------------------------------------------------
// Signatures

const SIGNATURE_DELIMITER = /^--\s?$/;
const MOBILE_FOOTER =
  /^\s*(sent from my .+|sent from (outlook|mail|yahoo mail)\b.*|get outlook for .+|enviado do meu .+|enviado de meu .+|enviado do (outlook|email|yahoo mail)\b.*|obter o outlook para .+|baixe o outlook para .+)\s*$/i;
const SIGN_OFF =
  /^\s*(atenciosamente|att|atte|abraços?|abs|um abraço|grato|grata|obrigad[oa]|muito obrigad[oa]|saudações|cordialmente|best|best regards|kind regards|regards|warm regards|best wishes|thanks|thank you|many thanks|cheers|sincerely)\s*[,.!]*\s*$/i;
/** A sign-off counts only this close to the end, and only short lines may follow it. */
const SIGN_OFF_WINDOW = 12;
const SIGNATURE_MAX_LINES = 8;
const SIGNATURE_MAX_LINE = 80;

/**
 * Removes the signature: everything after a "-- " line, "Sent from my iPhone" style
 * footers, and the short lines (name, title, phone) after a closing such as
 * "Atenciosamente," or "Best regards," near the end. The closing itself is kept.
 */
export function stripSignature(text: string): string {
  let lines = text.split(/\r?\n/);
  const delimiter = lines.findIndex((line) => SIGNATURE_DELIMITER.test(line));
  if (delimiter >= 0) lines = lines.slice(0, delimiter);
  lines = lines.filter((line) => !MOBILE_FOOTER.test(line));

  const nonEmpty = lines.map((line, i) => (line.trim() ? i : -1)).filter((i) => i >= 0);
  for (const i of nonEmpty.slice(-SIGN_OFF_WINDOW)) {
    if (!SIGN_OFF.test(lines[i])) continue;
    const rest = lines.slice(i + 1).filter((line) => line.trim());
    if (
      rest.length <= SIGNATURE_MAX_LINES &&
      rest.every((line) => line.trim().length <= SIGNATURE_MAX_LINE)
    ) {
      lines = lines.slice(0, i + 1);
    }
    break;
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Whole message

export function normalizeWhitespace(text: string): string {
  return text
    .replace(/[​-‍⁠﻿͏­]/g, "") // zero-width and soft hyphens
    .replace(/[   ]/g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The message's own words: text, without quotes or signature. */
export function cleanBody(body: MessageBody): string {
  if (body.format === "none") return "";
  const text = body.format === "plain" ? body.text : htmlToText(body.html);
  return normalizeWhitespace(stripSignature(stripQuotedReply(text)));
}

/** Cuts text to about `tokens` tokens at a word boundary, marking the cut. */
export function truncateToTokens(text: string, tokens: number): string {
  const max = tokens * CHARS_PER_TOKEN;
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const space = slice.search(/\s\S*$/);
  return `${(space > max * 0.8 ? slice.slice(0, space) : slice).trimEnd()}\n[…]`;
}

export type CleanMessage = {
  gmailMessageId: string;
  sentAt: Date;
  from: Address;
  to: Address[];
  cc: Address[];
  isFromUser: boolean;
  attachmentNames: string[];
  text: string;
  /**
   * Characters of the cleaned text before any token cap (D19): what the user would have
   * read. Feeds Note.threadChars, the time-saved estimate (PRD 0002 req. 28).
   */
  fullChars: number;
};

export function cleanMessage(message: ParsedMessage): CleanMessage {
  const full = cleanBody(message.body);
  return {
    gmailMessageId: message.gmailMessageId,
    sentAt: message.sentAt,
    from: message.from,
    to: message.to,
    cc: message.cc,
    isFromUser: message.isFromUser,
    attachmentNames: message.attachmentNames,
    text: truncateToTokens(full, MESSAGE_TOKEN_CAP),
    fullChars: charCount(full),
  };
}

// ---------------------------------------------------------------------------
// Thread text and budget

function formatAddress({ name, email }: Address): string {
  return name ? `${name} <${email}>` : email;
}

/**
 * "2026-12-10 14:05 (Thursday)": a message's date and time in the user's time zone, so
 * the model can resolve "quinta às 10h" against it (PRD 0002 req. 41, D47).
 */
export function localDateTime(date: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "long",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} (${parts.weekday})`;
}

/**
 * One message as the LLM sees it: a few header lines, then the text. With a time zone,
 * the date is local time (classify-thread.v2); without, UTC ISO as v1 had it.
 */
export function renderMessage(message: CleanMessage, timeZone?: string): string {
  const lines = [`From: ${formatAddress(message.from)}${message.isFromUser ? " (the user)" : ""}`];
  if (message.to.length) lines.push(`To: ${message.to.map(formatAddress).join(", ")}`);
  if (message.cc.length) lines.push(`Cc: ${message.cc.map(formatAddress).join(", ")}`);
  lines.push(
    `Date: ${timeZone ? localDateTime(message.sentAt, timeZone) : message.sentAt.toISOString()}`,
  );
  if (message.attachmentNames.length) {
    lines.push(`Attachments: ${message.attachmentNames.join(", ")}`);
  }
  lines.push("", message.text || "(no text)");
  return lines.join("\n");
}

export type FittedThread = {
  /** Oldest first. Always holds at least the newest message when there is one. */
  messages: CleanMessage[];
  /** Older messages left out to stay within the budget. */
  omitted: number;
  text: string;
  tokens: number;
};

function renderThread(
  subject: string,
  messages: CleanMessage[],
  omitted: number,
  timeZone?: string,
): string {
  const parts = [`Subject: ${subject || "(no subject)"}`];
  if (omitted > 0) {
    parts.push(`[${omitted} older message${omitted === 1 ? "" : "s"} left out]`);
  }
  const total = messages.length + omitted;
  messages.forEach((message, i) => {
    parts.push(
      `--- Message ${omitted + i + 1} of ${total} ---\n${renderMessage(message, timeZone)}`,
    );
  });
  return parts.join("\n\n");
}

/**
 * The thread as text within `budget` tokens. Keeps the newest messages and drops the
 * oldest first (PRD req. 12). If the newest alone is too long, its text is cut.
 */
export function fitThread(
  subject: string,
  messages: readonly CleanMessage[],
  budget = THREAD_TOKEN_BUDGET,
  /** Write message dates in this zone (D47). */
  timeZone?: string,
): FittedThread {
  const sorted = [...messages].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  let kept: CleanMessage[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const candidate = [sorted[i], ...kept];
    const text = renderThread(subject, candidate, i, timeZone);
    if (kept.length > 0 && estimateTokens(text) > budget) break;
    kept = candidate;
  }
  let omitted = sorted.length - kept.length;
  let text = renderThread(subject, kept, omitted, timeZone);

  if (estimateTokens(text) > budget && kept.length === 1) {
    // Only the newest message is left and it's still too long: cut its text to fit.
    const overhead = estimateTokens(
      renderThread(subject, [{ ...kept[0], text: "" }], omitted, timeZone),
    );
    kept = [
      { ...kept[0], text: truncateToTokens(kept[0].text, Math.max(0, budget - overhead - 2)) },
    ];
    omitted = sorted.length - 1;
    text = renderThread(subject, kept, omitted, timeZone);
  }
  return { messages: kept, omitted, text, tokens: estimateTokens(text) };
}
