import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { PlayTriangle } from "./LandingVideo";
import { VideoSeekButton } from "./VideoSeekButton";

// One card of "E o quadro continua trabalhando por você" (PRD 0009 §4.6, D229–D230): an
// icon tile, an optional "Novo" tag, the title, the text and a link into the video.
// Server-rendered; only the seek button runs in the browser.

export type FeatureTag = { text: string; className: string };

export function FeatureCard({
  icon,
  tileClassName,
  tag,
  title,
  children,
  seek,
}: {
  /** The icon inside the 56 px tile; the tile is hidden from screen readers. */
  icon: ReactNode;
  tileClassName: string;
  /** Plain text, not a live region (req. 17). */
  tag?: FeatureTag;
  title: string;
  children: ReactNode;
  seek: { at: number; time: string };
}) {
  return (
    <li className="flex flex-col items-start gap-3.5 rounded-m bg-white p-7 shadow-card">
      <span
        aria-hidden="true"
        className={cx("flex size-14 items-center justify-center rounded-m", tileClassName)}
      >
        {icon}
      </span>
      {tag && (
        <span className={cx("rounded-full px-2.5 text-body-xss font-bold", tag.className)}>
          {tag.text}
        </span>
      )}
      <h3 className="font-display text-[22px] leading-[1.3] font-semibold">{title}</h3>
      <p className="text-body-m">{children}</p>
      <VideoSeekButton
        at={seek.at}
        className="mt-auto inline-flex items-center gap-2 text-button-m underline decoration-secondary decoration-2 underline-offset-4"
      >
        <PlayTriangle size={12} />
        Ver no vídeo · {seek.time}
      </VideoSeekButton>
    </li>
  );
}
