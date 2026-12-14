"use client";

import type { ReactNode } from "react";
import { useLandingVideo } from "./LandingVideoProvider";

/**
 * A button that brings the landing video into view and plays it, with sound, from `at`
 * seconds: "Ver em 1 minuto", and the "Ver no vídeo" links of the three steps and the four
 * feature cards (PRD 0003 req. 6, 17; PRD 0009 req. 16).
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
