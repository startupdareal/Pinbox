import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingView } from "./LandingView";
import { CHAPTERS, TRANSCRIPT, VIDEO } from "./landing-video";

// The landing page's video (PRD 0003 §4.4, Tech. §7). jsdom has no media playback, so
// play(), pause(), currentTime and readyState are stubbed; play() fires "play" as a
// browser does when it starts.

let readyState = 1;
const times = new WeakMap<HTMLMediaElement, number>();
const play = vi.fn<(this: HTMLMediaElement) => Promise<void>>();
const scrollIntoView = vi.fn();

beforeEach(() => {
  readyState = 1;
  play.mockReset();
  play.mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return play.call(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
    configurable: true,
    get: () => readyState,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return times.get(this) ?? 0;
    },
    set(this: HTMLMediaElement, value: number) {
      times.set(this, value);
    },
  });
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderPage() {
  render(<LandingView action={vi.fn()} />);
  const region = screen.getByRole("region", { name: "Vídeo de apresentação do Pinbox" });
  const video = region.querySelector("video")!;
  const chapters = screen.getByRole("navigation", { name: "Capítulos do vídeo" });
  return { region, video, chapters };
}

const firstOverlay = () =>
  screen.queryByRole("button", { name: "Assistir ao vídeo do Pinbox, 55 segundos, com som" });
const chapterButton = (chapters: HTMLElement, label: string) =>
  within(chapters).getByRole("button", { name: new RegExp(label) });

describe("LandingVideo", () => {
  it("is a native video with poster, metadata preload, inline play and pt-BR captions", () => {
    const { video } = renderPage();
    expect(video).toHaveAttribute("src", VIDEO.src);
    expect(video).toHaveAttribute("poster", VIDEO.poster);
    expect(video).toHaveAttribute("preload", "metadata");
    expect(video).toHaveAttribute("playsinline");
    expect(video).not.toHaveAttribute("autoplay");
    const track = video.querySelector("track")!;
    expect(track).toHaveAttribute("kind", "captions");
    expect(track).toHaveAttribute("srclang", "pt-BR");
    expect(track).toHaveAttribute("label", "Português");
    expect(track).toHaveAttribute("src", VIDEO.captions);
  });

  it("never plays by itself: overlay and no controls until a click", () => {
    const { video } = renderPage();
    expect(play).not.toHaveBeenCalled();
    expect(firstOverlay()).toHaveTextContent("Ver em 55 segundos · com som");
    expect(video).not.toHaveAttribute("controls");
  });

  it("plays with sound on a click, hides the overlay and shows the controls", async () => {
    const { video } = renderPage();
    video.muted = true;
    await userEvent.click(firstOverlay()!);
    expect(play).toHaveBeenCalledOnce();
    expect(video.muted).toBe(false);
    expect(firstOverlay()).toBeNull();
    expect(video).toHaveAttribute("controls");
  });

  it.each(CHAPTERS.map((c) => [c.label, c.at] as const))(
    "chapter %s seeks to %ss and plays, without scrolling",
    async (label, at) => {
      const { video, chapters } = renderPage();
      await userEvent.click(chapterButton(chapters, label));
      expect(video.currentTime).toBe(at);
      expect(play).toHaveBeenCalledOnce();
      expect(scrollIntoView).not.toHaveBeenCalled();
    },
  );

  it("marks the chapter that holds the current time, once started", async () => {
    const { video, chapters } = renderPage();
    expect(within(chapters).queryByRole("button", { current: true })).toBeNull();

    await userEvent.click(firstOverlay()!);
    expect(chapterButton(chapters, "O caos da caixa")).toHaveAttribute("aria-current", "true");

    for (const [time, label] of [
      [16, "Conheça o Pinbox"],
      [30, "O quadro"],
      [40, "Agenda"],
      [50, "Stats for nerds"],
      [5, "O caos da caixa"],
    ] as const) {
      video.currentTime = time;
      fireEvent.timeUpdate(video);
      expect(within(chapters).getByRole("button", { current: true })).toHaveAccessibleName(
        new RegExp(label),
      );
    }
  });

  it("offers Assistir de novo when it ends, restarting from 0:00", async () => {
    const { video } = renderPage();
    await userEvent.click(firstOverlay()!);
    video.currentTime = 55;
    fireEvent.ended(video);

    const again = screen.getByRole("button", { name: "Assistir de novo ao vídeo do Pinbox" });
    expect(again).toHaveTextContent("Assistir de novo");
    await userEvent.click(again);
    expect(video.currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /Assistir de novo/ })).toBeNull();
  });

  it("Ver em 55 segundos scrolls the video to the middle and plays from 0:00", async () => {
    const { video } = renderPage();
    video.currentTime = 30;
    await userEvent.click(screen.getByRole("button", { name: "Ver em 55 segundos" }));
    expect(video.currentTime).toBe(0);
    expect(play).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
  });

  it.each([
    ["Ver no vídeo · 0:18", 18],
    ["Ver no vídeo · 0:23", 23.6],
    ["Ver no vídeo · 0:32", 32],
  ] as const)("%s seeks to %ss, scrolls and plays", async (name, at) => {
    const { video } = renderPage();
    await userEvent.click(screen.getByRole("button", { name }));
    expect(video.currentTime).toBe(at);
    expect(play).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it("scrolls instantly with reduced motion", async () => {
    // jsdom has no matchMedia: the page then scrolls smoothly, as above.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({ matches: query.includes("reduce"), media: query }),
    });
    try {
      renderPage();
      await userEvent.click(screen.getByRole("button", { name: "Ver em 55 segundos" }));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "center" });
    } finally {
      Reflect.deleteProperty(window, "matchMedia");
    }
  });

  it("waits for the metadata before seeking", async () => {
    readyState = 0;
    const { video, chapters } = renderPage();
    await userEvent.click(chapterButton(chapters, "Agenda"));
    // play() still runs inside the click, so the browser allows sound.
    expect(play).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(0);

    fireEvent(video, new Event("loadedmetadata"));
    expect(video.currentTime).toBe(38);
  });

  it("shows the overlay again when the browser refuses to play", async () => {
    const { video, chapters } = renderPage();
    await userEvent.click(firstOverlay()!);
    expect(firstOverlay()).toBeNull();

    play.mockImplementationOnce(() =>
      Promise.reject(new DOMException("blocked", "NotAllowedError")),
    );
    await userEvent.click(chapterButton(chapters, "Agenda"));
    await waitFor(() => expect(firstOverlay()).not.toBeNull());

    // Clicking it tries again, from where the video is.
    await userEvent.click(firstOverlay()!);
    expect(play).toHaveBeenCalledTimes(3);
    expect(video.currentTime).toBe(38);
    fireEvent.playing(video);
    expect(firstOverlay()).toBeNull();
  });

  it("keeps the overlay on a refused first play", async () => {
    renderPage();
    play.mockImplementationOnce(() =>
      Promise.reject(new DOMException("blocked", "NotAllowedError")),
    );
    await userEvent.click(firstOverlay()!);
    await waitFor(() => expect(firstOverlay()).not.toBeNull());
  });

  it("has the transcript in a closed <details>, every paragraph of the narration", async () => {
    const { region } = renderPage();
    const details = region.querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    const summary = within(details).getByText("Ler a transcrição do vídeo");
    expect(summary.tagName).toBe("SUMMARY");
    await userEvent.click(summary);
    expect(details).toHaveAttribute("open");
    const paragraphs = [...details.querySelectorAll("p")].map((p) => p.textContent);
    expect(paragraphs).toEqual(TRANSCRIPT.map((cues) => cues.join(" ")));
  });
});
