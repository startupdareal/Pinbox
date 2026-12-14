"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { signInWithGoogle } from "@/app/entrar/actions";
import { cx } from "@/lib/cx";
import { inDemo } from "@/lib/routes";
import { syncCopy, syncView, type SyncStatusData, type SyncTone } from "@/lib/sync-status";
import { RefreshIcon } from "../icons";
import { Button } from "../ui/Button";

const dots: Record<SyncTone, string> = {
  ok: "bg-success",
  busy: "bg-cta motion-safe:animate-pulse",
  warning: "bg-error",
};

function ReconnectButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="s" disabled={pending} aria-busy={pending} className="self-start">
      {pending ? syncCopy.reconnecting : syncCopy.reconnect}
    </Button>
  );
}

/** Asks the server for the status again. Exported for tests. */
export async function fetchSyncStatus(): Promise<SyncStatusData | null> {
  // The demo has no server-side account to ask about.
  if (inDemo()) return null;
  const response = await fetch("/api/sync-status", { cache: "no-store" });
  return response.ok ? ((await response.json()) as SyncStatusData) : null;
}

export type SyncStatusProps = {
  /** From the page's loader. */
  initial: SyncStatusData;
  /** "line": the sidebar's small line with a dot. "chip": the board header's gray chip. */
  variant?: "line" | "chip";
  /** For tests. */
  fetchStatus?: () => Promise<SyncStatusData | null>;
  now?: () => Date;
};

/**
 * "Sincronizado há 2 min", "Sincronizando…", or "Reconectar Gmail" when Google ended the
 * access (task 4.7). Polls while a sync runs (D18) and once a minute otherwise. When a
 * running sync finishes, the page refreshes so its new notes appear; so does a feature
 * staff turned on or off (PRD 0010 req. 22). No poll while Gmail needs reconnecting (D245).
 */
export function SyncStatus({
  initial,
  variant = "line",
  fetchStatus = fetchSyncStatus,
  now = () => new Date(),
}: SyncStatusProps) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [time, setTime] = useState(now);
  const view = syncView(data, time);
  const wasBusy = useRef(view.tone === "busy");
  const features = useRef(data.features);

  useEffect(() => {
    if (view.pollMs === null) return;
    const timer = setTimeout(async () => {
      try {
        const next = await fetchStatus();
        if (next) setData(next);
      } catch {
        // Offline or the server restarting: try again on the next tick.
      }
      setTime(now());
    }, view.pollMs);
    return () => clearTimeout(timer);
  }, [data, time, view.pollMs, fetchStatus, now]);

  useEffect(() => {
    const busy = view.tone === "busy";
    if (wasBusy.current && !busy) router.refresh();
    wasBusy.current = busy;
  }, [view.tone, router]);

  useEffect(() => {
    const before = features.current;
    const next = data.features;
    if (!next) return;
    features.current = next;
    if (
      before &&
      (before.followUpNudge !== next.followUpNudge ||
        before.boardSuggestions !== next.boardSuggestions)
    ) {
      router.refresh();
    }
  }, [data.features, router]);

  if (variant === "chip") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p
          role="status"
          aria-label={syncCopy.label}
          className={cx(
            "inline-flex min-h-12 items-center gap-2 rounded-m px-4 py-2 text-body-s font-medium",
            view.tone === "warning" ? "bg-tertiary" : "bg-gray-400",
          )}
        >
          {view.tone === "warning" ? (
            <span
              aria-hidden="true"
              className={cx("size-2 flex-none rounded-full", dots.warning)}
            />
          ) : (
            <RefreshIcon
              size={18}
              className={cx("flex-none", view.tone === "busy" && "motion-safe:animate-spin")}
            />
          )}
          <span suppressHydrationWarning>{view.text}</span>
        </p>
        {view.reconnect && (
          <form action={signInWithGoogle}>
            <ReconnectButton />
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p
        role="status"
        aria-label={syncCopy.label}
        className="flex items-start gap-2 text-body-xss font-medium"
      >
        <span
          aria-hidden="true"
          className={cx("mt-1 size-2 flex-none rounded-full", dots[view.tone])}
        />
        {/* The server's clock and the browser's may sit on two sides of a minute. */}
        <span suppressHydrationWarning>{view.text}</span>
      </p>
      {view.reconnect && (
        <form action={signInWithGoogle}>
          <ReconnectButton />
        </form>
      )}
    </div>
  );
}
