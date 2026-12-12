import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CHAPTERS, STEP_SEEKS, TRANSCRIPT, VIDEO, chapterAt } from "./landing-video";

const vtt = readFileSync(
  path.resolve(__dirname, "../../../public", VIDEO.captions.slice(1)),
  "utf8",
);

/** Each cue's text, its lines joined with a space. */
function cues(source: string): { start: number; text: string }[] {
  return source
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split("\n");
      const timing = lines.findIndex((line) => line.includes("-->"));
      if (timing < 0) return [];
      const [h, m, s] = lines[timing].split(" --> ")[0].split(":").map(Number);
      return [
        {
          start: h * 3600 + m * 60 + s,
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

describe("landing video data", () => {
  it("has the captions' every cue in the transcript, in order (D65)", () => {
    expect(TRANSCRIPT.flat()).toEqual(cues(vtt).map((cue) => cue.text));
  });

  it("starts each chapter at or just before its narration (D68)", () => {
    const all = cues(vtt);
    const startOf = (text: string) => all.find((cue) => cue.text === text)!.start;
    expect(CHAPTERS[1].at).toBeLessThanOrEqual(startOf("Conheça o Pinbox."));
    expect(startOf("Conheça o Pinbox.") - CHAPTERS[1].at).toBeLessThan(1);
    expect(CHAPTERS[3].at).toBeLessThanOrEqual(
      startOf("Reuniões e prazos dos seus e-mails viram compromissos na agenda."),
    );
  });

  it("lists chapters and steps in order, inside the 55 s, with matching labels", () => {
    for (const list of [CHAPTERS, STEP_SEEKS]) {
      const ats = list.map((item) => item.at);
      expect(ats).toEqual([...ats].sort((a, b) => a - b));
      expect(Math.max(...ats)).toBeLessThan(55);
      for (const item of list) expect(toSeconds(item.time)).toBe(Math.floor(item.at));
    }
  });

  it("finds the chapter that holds a time", () => {
    expect(chapterAt(0)).toBe(0);
    expect(chapterAt(15.19)).toBe(1); // 50 ms slack after a seek
    expect(chapterAt(15.1)).toBe(0);
    expect(chapterAt(23.6)).toBe(2);
    expect(chapterAt(42.9)).toBe(3);
    expect(chapterAt(55)).toBe(4);
  });
});
