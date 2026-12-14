import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHAPTERS,
  FEATURE_SEEKS,
  PLAY_LABELS,
  STEP_SEEKS,
  VIDEO,
  VIDEO_DURATION,
  chapterAt,
} from "./landing-video";
import { VIDEO_COMPLETE_SECONDS } from "@/lib/funnel";

const vtt = readFileSync(
  path.resolve(__dirname, "../../../public", VIDEO.captions.slice(1)),
  "utf8",
);

const clock = (value: string) => {
  const [h, m, s] = value.trim().split(":").map(Number);
  return h * 3600 + m * 60 + s;
};

/** Each cue's times and text, its lines joined with a space. */
function cues(source: string): { start: number; end: number; text: string }[] {
  return source
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split("\n");
      const timing = lines.findIndex((line) => line.includes("-->"));
      if (timing < 0) return [];
      const [start, end] = lines[timing].split(" --> ").map(clock);
      return [
        {
          start,
          end,
          text: lines
            .slice(timing + 1)
            .join(" ")
            .trim(),
        },
      ];
    });
}

const toSeconds = (time: string) => {
  const [m, s] = time.split(":").map(Number);
  return m * 60 + s;
};

const all = cues(vtt);
const startOf = (text: string) => all.find((cue) => cue.text.startsWith(text))!.start;

describe("landing video data (PRD 0009 §4.1–4.4)", () => {
  it("has valid captions: cues in time order, no overlaps, all before the end (req. 10)", () => {
    expect(vtt.replace(/^\uFEFF/, "").startsWith("WEBVTT")).toBe(true);
    expect(all).toHaveLength(23);
    all.forEach((cue, i) => {
      expect(cue.text).not.toBe("");
      expect(cue.end).toBeGreaterThan(cue.start);
      if (i > 0) expect(cue.start).toBeGreaterThanOrEqual(all[i - 1].end);
    });
    expect(all.at(-1)!.end).toBeLessThan(VIDEO_DURATION);
  });

  it("starts each chapter at or less than 1 s before its narration (req. 7–8)", () => {
    const firstCue = [
      "142 e-mails desde ontem.",
      "Conheça o Pinbox.",
      "A IA lê a sua caixa",
      "Mandou e ficou sem resposta?",
      "Reuniões e prazos dos e-mails",
      "E a IA sugere quadros",
      "E você acompanha cada minuto",
    ];
    expect(CHAPTERS).toHaveLength(firstCue.length);
    CHAPTERS.forEach((chapter, i) => {
      const cue = startOf(firstCue[i]);
      expect(chapter.at).toBeLessThanOrEqual(cue);
      expect(cue - chapter.at).toBeLessThan(1);
    });
  });

  it("lists chapters and seeks in order, inside the video, with matching labels", () => {
    for (const list of [CHAPTERS, STEP_SEEKS, Object.values(FEATURE_SEEKS)]) {
      const ats = list.map((item) => item.at);
      expect(ats).toEqual([...ats].sort((a, b) => a - b));
      expect(Math.max(...ats)).toBeLessThan(VIDEO_DURATION);
      for (const item of list) expect(toSeconds(item.time)).toBe(Math.floor(item.at));
    }
  });

  it("lands each feature card on its chapter (req. 16)", () => {
    const label = (at: number) => CHAPTERS[chapterAt(at)].label;
    expect(label(FEATURE_SEEKS.awaiting.at)).toBe("Sem resposta");
    expect(label(FEATURE_SEEKS.agenda.at)).toBe("Agenda");
    expect(label(FEATURE_SEEKS.suggestions.at)).toBe("Sugestões da IA");
    expect(label(FEATURE_SEEKS.stats.at)).toBe("Stats");
  });

  it("keeps the steps on their scenes: sign-in, the board, Resolveu? (req. 9)", () => {
    expect(STEP_SEEKS.map((s) => s.at)).toEqual([18, 23.6, 32]);
    expect(STEP_SEEKS[0].at).toBeLessThan(startOf("Entre com o Google"));
    expect(STEP_SEEKS[2].at).toBeLessThan(startOf("Resolveu?"));
  });

  it("counts the video as complete where the closing line starts (PRD 0009 req. 18)", () => {
    // The closing line opens with the cue "Pinbox.", after the last feature (Stats).
    const closing = all.find((cue) => cue.text === "Pinbox.")!;
    expect(closing.start).toBeGreaterThan(CHAPTERS.at(-1)!.at);
    expect(Math.abs(VIDEO_COMPLETE_SECONDS - closing.start)).toBeLessThan(0.1);
  });

  it("names each play label with its visible words first (WCAG 2.5.3, D232)", () => {
    const words = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    for (const { text, aria } of Object.values(PLAY_LABELS))
      expect(words(aria).startsWith(words(text))).toBe(true);
  });

  it("finds the chapter that holds a time", () => {
    expect(chapterAt(0)).toBe(0);
    expect(chapterAt(15.19)).toBe(1); // 50 ms slack after a seek
    expect(chapterAt(15.1)).toBe(0);
    expect(chapterAt(23.6)).toBe(2);
    expect(chapterAt(36.29)).toBe(3);
    expect(chapterAt(40.9)).toBe(3);
    expect(chapterAt(45.3)).toBe(5);
    expect(chapterAt(59.8)).toBe(6);
  });
});
