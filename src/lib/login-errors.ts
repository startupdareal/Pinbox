// Why a sign-in didn't finish, read from /entrar?error=… (PRD req. 5).
//
// Auth.js sends errors to the login page as ?error=<code>. The page only ever maps a
// known code to fixed copy: it never shows the URL's text, so a crafted link can't put
// words on our page.

/** Our own code: Google signed the user in but without the gmail.readonly permission. */
export const GMAIL_NOT_GRANTED = "GmailNotGranted";

export type LoginProblem =
  /** Declined on Google's screen, or unticked the Gmail permission. */
  | "gmail-declined"
  /** Anything else that stopped sign-in. */
  | "failed";

export function loginProblem(error: unknown): LoginProblem | null {
  if (typeof error !== "string" || error === "") return null;
  // OAuthCallbackError: Google returned an error to the callback. With Google the usual
  // one is access_denied, from "Cancelar" on the consent screen.
  if (error === GMAIL_NOT_GRANTED || error === "OAuthCallbackError") return "gmail-declined";
  return "failed";
}

/** /entrar?desconectado=1: where "Desconectar Gmail" lands (task 10.2). */
export const DISCONNECTED_PARAM = "desconectado";

export function cameFromDisconnect(value: unknown): boolean {
  return value === "1";
}

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

/** True when Google's granted scopes include read-only Gmail access. */
export function hasGmailReadonly(scope: string | null | undefined): boolean {
  return (scope ?? "").split(/\s+/).includes(GMAIL_READONLY_SCOPE);
}
