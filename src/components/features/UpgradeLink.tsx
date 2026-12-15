"use client";

import { FUNNEL_PATH } from "@/lib/funnel";
import { lockedCopy, upgradeHref, type Contact } from "@/lib/features";
import { inDemo } from "@/lib/routes";

/** Records the click (req. 19, D243): a beacon, so it survives the page leaving. */
function recordUpgradeClick() {
  if (inDemo() || typeof navigator.sendBeacon !== "function") return;
  const body = new Blob([JSON.stringify({ name: "UPGRADE_CLICK" })], {
    type: "application/json",
  });
  navigator.sendBeacon(FUNNEL_PATH, body);
}

/**
 * "Assine agora" (PRD 0010 req. 19–20): a lime link, 44 px tall, never part of the locked
 * content. The upgrade page, else an e-mail to support (D236); nothing when neither is set.
 */
export function UpgradeLink({ contact }: { contact: Contact }) {
  const href = upgradeHref(contact);
  if (!href) return null;
  return (
    <a
      href={href}
      onClick={recordUpgradeClick}
      className="inline-flex min-h-11 items-center justify-center rounded-m bg-primary px-5 text-button-m font-bold text-black no-underline hover:bg-primary/85"
    >
      {lockedCopy.upgrade}
    </a>
  );
}
