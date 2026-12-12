"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

// The landing page's video state, shared by the hero button, the player and the step
// links (PRD 0003 req. 21). The video never autoplays: play() only runs from a click.

export type PlayOptions = {
  /** Bring the video to the middle of the screen first (hero and step links). */
  scroll?: boolean;
};

export type LandingVideoState = {
  /** It has played at least once: the native controls show from then on. */
  started: boolean;
  ended: boolean;
  /** The browser refused to play (a rejected play() promise): show the overlay again. */
  blocked: boolean;
};

type LandingVideoContext = {
  videoRef: RefObject<HTMLVideoElement | null>;
  state: LandingVideoState;
  /** Plays with sound, from `at` seconds if given, else from where it is. */
  play: (at?: number, options?: PlayOptions) => void;
  /** For the <video> element's events. */
  onPlay: () => void;
  onPlaying: () => void;
  onEnded: () => void;
};

const Context = createContext<LandingVideoContext | null>(null);

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const INITIAL: LandingVideoState = { started: false, ended: false, blocked: false };

export function LandingVideoProvider({ children }: { children: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<LandingVideoState>(INITIAL);

  const play = useCallback((at?: number, options: PlayOptions = {}) => {
    const video = videoRef.current;
    if (!video) return;
    setState((s) => (s.blocked ? { ...s, blocked: false } : s));

    if (options.scroll) {
      video.scrollIntoView({
        behavior: prefersReducedMotion() ? "instant" : "smooth",
        block: "center",
      });
    }
    if (at !== undefined) {
      // Setting currentTime before the metadata has loaded is lost: wait for it.
      if (video.readyState >= 1) video.currentTime = at;
      else
        video.addEventListener(
          "loadedmetadata",
          () => {
            video.currentTime = at;
          },
          { once: true },
        );
    }
    // play() right away, still inside the click, so the browser allows sound.
    video.muted = false;
    let started: Promise<void> | undefined;
    try {
      started = video.play();
    } catch {
      started = Promise.reject(new Error("play() threw"));
    }
    Promise.resolve(started).catch(() => setState((s) => ({ ...s, blocked: true })));
  }, []);

  const value = useMemo<LandingVideoContext>(
    () => ({
      videoRef,
      state,
      play,
      onPlay: () => setState((s) => ({ ...s, started: true, ended: false })),
      onPlaying: () => setState((s) => (s.blocked ? { ...s, blocked: false } : s)),
      onEnded: () => setState((s) => ({ ...s, ended: true })),
    }),
    [state, play],
  );

  return <Context value={value}>{children}</Context>;
}

export function useLandingVideo(): LandingVideoContext {
  const value = useContext(Context);
  if (!value) throw new Error("useLandingVideo needs a <LandingVideoProvider>");
  return value;
}
