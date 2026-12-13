// Sending funnel events from the browser (PRD 0006 req. 6, D136). The session id lives in
// sessionStorage only: no cookie, nothing that survives the tab. Each event goes once per
// tab, sent with sendBeacon so a click that leaves the page (to Google) still gets through.

import { FUNNEL_PATH, FUNNEL_SESSION_KEY, type BrowserFunnelEvent } from "./funnel";

const SENT_KEY = "pinbox-funnel-sent";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Storage blocked (private mode, settings): no funnel, nothing breaks.
    return null;
  }
}

/** This tab's funnel id, created on first use. Null when sessionStorage isn't available. */
export function funnelSessionId(): string | null {
  const store = storage();
  if (!store) return null;
  let id = store.getItem(FUNNEL_SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID();
    store.setItem(FUNNEL_SESSION_KEY, id);
  }
  return id;
}

function post(body: object): void {
  const data = JSON.stringify(body);
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    if (navigator.sendBeacon(FUNNEL_PATH, new Blob([data], { type: "application/json" }))) return;
  }
  void fetch(FUNNEL_PATH, {
    method: "POST",
    body: data,
    headers: { "Content-Type": "application/json" },
    keepalive: true,
  }).catch(() => {});
}

/** Sends `name` once per tab. Best effort: never throws, never waits. */
export function sendFunnelEvent(name: BrowserFunnelEvent): void {
  const store = storage();
  const sessionId = funnelSessionId();
  if (!store || !sessionId) return;
  const sent = new Set((store.getItem(SENT_KEY) ?? "").split(",").filter(Boolean));
  if (sent.has(name)) return;
  sent.add(name);
  store.setItem(SENT_KEY, [...sent].join(","));
  post({ name, sessionId });
}

/** After sign-in: tells the server which tab the signup came from (D133). Once per tab. */
export function linkFunnelSession(): void {
  const store = storage();
  const sessionId = store?.getItem(FUNNEL_SESSION_KEY);
  if (!store || !sessionId || store.getItem(`${SENT_KEY}-link`)) return;
  store.setItem(`${SENT_KEY}-link`, "1");
  post({ link: sessionId });
}
