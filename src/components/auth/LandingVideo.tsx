"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { VIDEO_COMPLETE_SECONDS } from "@/lib/funnel";
import { sendFunnelEvent } from "@/lib/funnel-client";
import { Tag } from "../ui/Tag";
import { useLandingVideo } from "./LandingVideoProvider";
import { CHAPTERS, PLAY_LABELS, TRANSCRIPT, VIDEO, chapterAt } from "./landing-video";

// The landing page's video (PRD 0003 §4.4): a native <video> behind a play button, two
// decorative sticky notes, chapters and the transcript. Nothing plays until a click.

export function PlayTriangle({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
    </svg>
  );
}

export function LandingVideo() {
  const { videoRef, state, play, onPlay, onPlaying, onEnded } = useLandingVideo();
  // Re-renders only when the chapter changes: React skips a state set to the same value.
  const [chapter, setChapter] = useState(0);
  const showOverlay = !state.started || state.ended || state.blocked;
  const labels = state.ended ? PLAY_LABELS.again : PLAY_LABELS.first;

  return (
    <section
      aria-label="Vídeo de apresentação do Pinbox"
      className="mx-auto flex w-full max-w-[1368px] flex-col items-center gap-6 px-4 pt-18 pb-24 nav:px-10"
    >
      <div className="relative w-full max-w-[1160px]">
        {/* Decoration only; hidden on phones, where they would cover the video. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -left-11 z-2 hidden -rotate-4 flex-col gap-0.5 rounded-m bg-primary px-4.5 py-4 text-left shadow-card motion-reduce:rotate-0 nav:flex"
        >
          <span className="text-button-s font-medium">Desde ontem</span>
          <span className="font-display text-[22px] leading-[1.2] font-bold whitespace-nowrap">
            142 e-mails → 6 post-its
          </span>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-24 -right-10 z-2 hidden w-[200px] rotate-3 flex-col gap-1.5 rounded-m bg-tertiary px-4.5 py-4 text-left shadow-card motion-reduce:rotate-0 nav:flex"
        >
          <Tag tone="orange" className="self-start">
            Tempo de volta
          </Tag>
          <span className="font-display text-subtitle-s leading-[1.2] font-bold">
            4h 52min economizadas no mês
          </span>
        </div>

        <div className="relative z-1 overflow-hidden rounded-[20px] bg-black shadow-[0_30px_80px_rgba(0,0,0,0.18)]">
          <video
            ref={videoRef}
            src={VIDEO.src}
            poster={VIDEO.poster}
            preload="metadata"
            playsInline
            controls={state.started}
            onPlay={(event) => {
              setChapter(chapterAt(event.currentTarget.currentTime));
              onPlay();
              sendFunnelEvent("VIDEO_PLAY");
            }}
            onPlaying={onPlaying}
            onEnded={onEnded}
            onTimeUpdate={(event) => {
              const time = event.currentTarget.currentTime;
              setChapter(chapterAt(time));
              if (time >= VIDEO_COMPLETE_SECONDS) sendFunnelEvent("VIDEO_COMPLETE");
            }}
            className="block aspect-video w-full bg-black"
          >
            <track kind="captions" srcLang="pt-BR" label="Português" src={VIDEO.captions} />
          </video>
          {showOverlay && (
            <button
              type="button"
              aria-label={labels.aria}
              onClick={() => play(state.ended ? 0 : undefined)}
              className={cx(
                "group absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-[20px]",
                "bg-linear-to-b from-transparent from-35% to-black/62 text-white",
                // The frame clips anything outside it: draw the focus ring inside.
                "focus-visible:outline-offset-[-8px]!",
              )}
            >
              <span
                aria-hidden="true"
                className="flex size-16 items-center justify-center rounded-full bg-primary text-black shadow-[0_16px_40px_rgba(0,0,0,0.35)] transition-transform duration-200 group-hover:scale-106 motion-reduce:transition-none nav:size-28"
              >
                <PlayTriangle size={28} className="ml-1 nav:size-10" />
              </span>
              <span className="rounded-m bg-black px-4 py-2 text-button-l">{labels.text}</span>
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Capítulos do vídeo" className="mt-2 flex flex-wrap justify-center gap-2">
        {CHAPTERS.map((item, index) => {
          const current = state.started && index === chapter;
          return (
            <button
              key={item.label}
              type="button"
              aria-current={current ? "true" : undefined}
              onClick={() => play(item.at)}
              className={cx(
                // 40 px pill, 44 px hit area.
                "relative inline-flex h-10 items-center gap-2 rounded-full px-4 text-button-m font-semibold",
                "before:absolute before:inset-x-0 before:-inset-y-0.5",
                current ? "bg-black text-white" : "bg-gray-400 hover:bg-gray-500",
              )}
            >
              <span className="tabular-nums opacity-75">{item.time}</span>
              {item.label}
            </button>
          );
        })}
      </nav>

      <details className="group w-full max-w-[760px]">
        <summary className="flex cursor-pointer list-none items-center justify-center gap-2 text-button-m font-semibold [&::-webkit-details-marker]:hidden">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            className="transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none"
          >
            <path d="M6 3l5 5-5 5" />
          </svg>
          Ler a transcrição do vídeo
        </summary>
        <div className="mt-4 flex flex-col gap-2.5 rounded-m bg-gray-300 px-7 py-6 text-left text-body-m leading-[1.6]">
          {TRANSCRIPT.map((paragraph) => (
            <p key={paragraph[0]}>{paragraph.join(" ")}</p>
          ))}
        </div>
      </details>
    </section>
  );
}
