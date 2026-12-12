"use client";

import Link from "next/link";
import { nav } from "@/lib/copy";
import { routes } from "@/lib/routes";
import { StatsIcon } from "../icons";
import { iconButtonClasses } from "../ui/IconButton";
import { Tooltip } from "../ui/Tooltip";

/**
 * The sidebar's "Stats for nerds" button (PRD 0002 §4.5): lime while on /stats, with the
 * black tooltip below it. A client component so the Tooltip clones a Link made here: the
 * sidebar also renders on the server (its fallback), where a Link passed down from a
 * Server Component arrives as a lazy reference that can't be cloned.
 */
export function StatsLink({ current }: { current: boolean }) {
  return (
    <Tooltip label={nav.stats} side="bottom">
      <Link
        href={routes.stats}
        aria-label={nav.stats}
        aria-current={current ? "page" : undefined}
        className={iconButtonClasses(current ? "lime" : "white")}
      >
        <StatsIcon size={22} />
      </Link>
    </Tooltip>
  );
}
