"use client";

import { useEffect } from "react";
import type { BrowserFunnelEvent } from "@/lib/funnel";
import { linkFunnelSession, sendFunnelEvent } from "@/lib/funnel-client";

/** Sends a funnel event once when it mounts (PRD 0006 req. 6). Renders nothing. */
export function FunnelBeacon({ event }: { event: BrowserFunnelEvent }) {
  useEffect(() => sendFunnelEvent(event), [event]);
  return null;
}

/** After sign-in: links this tab's funnel session to the new account (D133). */
export function FunnelLink() {
  useEffect(() => linkFunnelSession(), []);
  return null;
}
