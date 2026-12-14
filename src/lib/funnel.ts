// The signup funnel's shared names (PRD 0006 req. 6). Browser and server.

/** Events the browser may send before sign-in (D136). The other three are server-only. */
export const BROWSER_FUNNEL_EVENTS = [
  "LANDING_VIEW",
  "GOOGLE_CLICK",
  "CONSENT_DENIED",
  "VIDEO_PLAY",
  "VIDEO_COMPLETE",
] as const;
export type BrowserFunnelEvent = (typeof BROWSER_FUNNEL_EVENTS)[number];

/** Where the browser sends them. */
export const FUNNEL_PATH = "/api/funnel";

/** A random id per browser tab, kept in sessionStorage (no cookie, no cross-visit link). */
export const FUNNEL_SESSION_KEY = "pinbox-funnel-session";

/**
 * `VIDEO_COMPLETE` = the landing video reached 54 s, where the closing line starts
 * (PRD 0003 §8; PRD 0009 req. 18, D224). It was 48 s in the 55-second cut, so the admin
 * funnel's "completed" rate compares only from the v3 release on.
 */
export const VIDEO_COMPLETE_SECONDS = 54;

/** The session id's shape: what `crypto.randomUUID()` makes. */
export const FUNNEL_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
