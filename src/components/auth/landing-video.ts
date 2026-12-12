// The landing page's video: files, chapters, the steps' seek times and the transcript
// (PRD 0003 §4.4, §4.6; D65, D68). Plain data, not a client module, so the server page
// can read it too.

export const VIDEO = {
  src: "/video/pinbox-reel.mp4",
  poster: "/video/pinbox-reel-poster.jpg",
  captions: "/video/pinbox-reel.pt-BR.vtt",
} as const;

export type Chapter = { at: number; time: string; label: string };

/** Times checked against the captions: "Conheça o Pinbox" starts at 15.4 s (D68). */
export const CHAPTERS: readonly Chapter[] = [
  { at: 0, time: "0:00", label: "O caos da caixa" },
  { at: 15.2, time: "0:15", label: "Conheça o Pinbox" },
  { at: 23.6, time: "0:23", label: "O quadro" },
  { at: 38, time: "0:38", label: "Agenda" },
  { at: 43, time: "0:43", label: "Stats for nerds" },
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

export const PLAY_LABELS = {
  first: {
    text: "Ver em 55 segundos · com som",
    aria: "Assistir ao vídeo do Pinbox, 55 segundos, com som",
  },
  again: { text: "Assistir de novo", aria: "Assistir de novo ao vídeo do Pinbox" },
} as const;

/**
 * The narration, cue by cue as in the captions file, in the design's four paragraphs. A
 * test checks every cue of the .vtt is here, so the two can't drift (D65).
 */
export const TRANSCRIPT: readonly (readonly string[])[] = [
  [
    "142 e-mails desde ontem.",
    "E a manhã mal começou.",
    "No meio de tudo isso, só seis precisam de você.",
    "Mas quais?",
    "Achar esses seis leva tempo.",
    "Tempo que você não tem.",
  ],
  [
    "Conheça o Pinbox.",
    "Entre com o Google, em um clique.",
    "Sem cadastro, sem senha nova.",
    "A IA lê a sua caixa e fixa no quadro só o que importa:",
    "respostas, tarefas e prazos.",
    "Cada conversa, em duas linhas.",
  ],
  [
    "Resolveu? Um clique.",
    "E o Pinbox mostra quanto tempo de leitura você economizou.",
    "Reuniões e prazos dos seus e-mails viram compromissos na agenda.",
    "Sozinhos.",
    "E você acompanha cada minuto que ganhou de volta.",
  ],
  ["Pinbox.", "Recupere o controle da sua inbox.", "Comece agora em pinbox.app."],
];
