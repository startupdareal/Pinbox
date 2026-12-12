"use client";

import type { ReactNode } from "react";
import { useLandingVideo } from "./LandingVideoProvider";

/**
 * A button that brings the landing video into view and plays it, with sound, from `at`
 * seconds: "Ver em 55 segundos" and the three steps' "Ver no vídeo" links (req. 6, 17).
 */
export function VideoSeekButton({
  at,
  className,
  children,
}: {
  at: number;
  className?: string;
  children: ReactNode;
}) {
  const { play } = useLandingVideo();
  return (
    <button type="button" className={className} onClick={() => play(at, { scroll: true })}>
      {children}
    </button>
  );
}
