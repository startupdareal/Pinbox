"use client";

// Sends the browser's time zone once per tab session (task 10.5). The server saves it
// only while the user has never set one, so this is safe to call on every visit.

import { useEffect } from "react";

const SENT_KEY = "pinbox:time-zone-sent";

export function BrowserTimeZone({ action }: { action: (timeZone: string) => Promise<void> }) {
  useEffect(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone) return;
    try {
      if (sessionStorage.getItem(SENT_KEY) === timeZone) return;
      sessionStorage.setItem(SENT_KEY, timeZone);
    } catch {
      // Storage blocked: send anyway; the server ignores repeats.
    }
    action(timeZone).catch(() => {
      // Not worth bothering the user: the default zone stays, and Settings can change it.
    });
  }, [action]);
  return null;
}
