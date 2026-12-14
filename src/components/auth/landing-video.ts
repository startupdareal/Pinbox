// The landing page's video: files, chapters and the seek times of the steps and feature
// cards (PRD 0003 §4.4, §4.6; PRD 0009; D68, D221, D230). Plain data, not a client module,
// so the server page can read it too.

/** New names for the v3 cut, so caches never serve the old video (D221). */
export const VIDEO = {
  src: "/video/pinbox-reel-v3.mp4",
  poster: "/video/pinbox-reel-v3-poster.jpg",
  captions: "/video/pinbox-reel-v3.pt-BR.vtt",
} as const;

/** The video's length in seconds; a test checks the file is at least this long (D231). */
export const VIDEO_DURATION = 59.8;

export type Chapter = { at: number; time: string; label: string };

/** Each starts just before its narration, checked against the captions (PRD 0009 req. 7–8). */
export const CHAPTERS: readonly Chapter[] = [
  { at: 0, time: "0:00", label: "Caos na caixa" },
  { at: 15.2, time: "0:15", label: "Conheça o Pinbox" },
  { at: 23.6, time: "0:23", label: "O quadro" },
  { at: 36.3, time: "0:36", label: "Sem resposta" },
  { at: 41, time: "0:41", label: "Agenda" },
  { at: 45.3, time: "0:45", label: "Sugestões da IA" },
  { at: 50, time: "0:50", label: "Stats" },
];

/** The chapter that contains a time: the last one that has started (with 50 ms slack). */
export function chapterAt(seconds: number): number {
  let current = 0;
  CHAPTERS.forEach((chapter, index) => {
    if (seconds >= chapter.at - 0.05) current = index;
  });
  return current;
}

/** Where each of the three steps' "Ver no vídeo" links jumps. */
export const STEP_SEEKS = [
  { at: 18, time: "0:18" },
  { at: 23.6, time: "0:23" },
  { at: 32, time: "0:32" },
] as const;

/**
 * Where the four feature cards' "Ver no vídeo" links jump (PRD 0009 req. 15–16): the
 * starts of "Sem resposta", "Agenda", "Sugestões da IA" and "Stats".
 */
export const FEATURE_SEEKS = {
  awaiting: { at: 36.3, time: "0:36" },
  agenda: { at: 41, time: "0:41" },
  suggestions: { at: 45.3, time: "0:45" },
  stats: { at: 50, time: "0:50" },
} as const;

/**
 * The play overlay's text and accessible name. Each name starts with the visible words,
 * so voice control can say them (WCAG 2.5.3, D232; PRD 0009 req. 5 had "Assistir ao
 * vídeo do Pinbox, 1 minuto, com som").
 */
export const PLAY_LABELS = {
  first: {
    text: "Veja em 1 minuto · com som",
    aria: "Veja em 1 minuto, com som, o vídeo do Pinbox",
  },
  again: { text: "Assistir de novo", aria: "Assistir de novo ao vídeo do Pinbox" },
} as const;
