// The link to a thread in Gmail (PRD 0005 req. 27, D91). One builder for every "Abrir no
// Gmail": with the connected address, Gmail opens that account even when another one is
// signed in first. Google doesn't document these addresses: D91 lists the candidates, and
// the manual check in tasks-0005 8.3 picks the one that works. Until then, (a).
//
//   (a) https://mail.google.com/mail/?authuser={email}#all/{id}
//   (b) https://mail.google.com/mail/u/{email}/#all/{id}   (the PRD's form)
//   (c) https://mail.google.com/mail/u/0/#all/{id}         (the browser's first account)

export const GMAIL_LINK_FORMATS = ["authuser", "u-email", "u-0"] as const;
export type GmailLinkFormat = (typeof GMAIL_LINK_FORMATS)[number];

/** The format in use. Change it here after the check in 8.3. */
export const GMAIL_LINK_FORMAT: GmailLinkFormat = "authuser";

export function gmailThreadUrl(
  gmailThreadId: string,
  accountEmail?: string | null,
  format: GmailLinkFormat = GMAIL_LINK_FORMAT,
): string {
  const thread = `#all/${encodeURIComponent(gmailThreadId)}`;
  const email = accountEmail?.trim();
  if (!email || format === "u-0") return `https://mail.google.com/mail/u/0/${thread}`;
  if (format === "u-email") {
    return `https://mail.google.com/mail/u/${encodeURIComponent(email)}/${thread}`;
  }
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}${thread}`;
}
