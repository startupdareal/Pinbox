import Link from "next/link";
import { routes } from "@/lib/routes";
import { Mascot } from "../brand/Mascot";
import { ChevronLeftIcon, LogoMark } from "../icons";
import { HandArrow } from "./HandArrow";
import { PostItDigit } from "./PostItDigit";

// The root 404 (PRD 0007 §4.2), as in the "Erro 404 — página não encontrada" artboard. No
// app chrome, and the same for everyone, signed in or not. The display fonts' variables come
// from the page (src/app/not-found.tsx); every family here falls back to a sensible stack.

export const notFoundCopy = {
  label: "Erro 404 · página não encontrada",
  hiddenError: "Erro 404",
  heading: ["Desculpa,", "mas não tem", "nada aqui."],
  text: "O link pode estar quebrado, ou a página mudou de lugar. Seus post-its continuam onde você deixou.",
  backToBoard: "Voltar ao quadro",
  home: "Ir para a página inicial",
  aside: "juro que procurei em todos os",
  asideEnd: "post-its…",
} as const;

const DIGITS = [
  { digit: "4", color: "lime", rotate: -7, offsetY: 6 },
  { digit: "0", color: "orange", rotate: 4, offsetY: -10 },
  { digit: "4", color: "lime", rotate: -2, offsetY: 4 },
] as const;

/**
 * The heading lines: 48 px on phones (req. 9), a little less on screens narrower than about
 * 330 px, where "mas não tem" and "nada aqui." need 290 px at 48 px and would wrap.
 */
const LINE_SIZE = "[--nf-line:min(48px,calc((100vw-32px)/6.1))]";

/** Lift on hover only without reduced motion (req. 7.4); the purple ring on focus (D180). */
const BUTTON =
  "inline-flex h-14 w-full items-center justify-center gap-2.5 rounded-[12px] px-7 text-[17px] font-bold no-underline " +
  "motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 nav:w-auto " +
  "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-cta";

/*
 * Text and panel sit side by side from the `wide` breakpoint (1208 px), where both fit at
 * their design widths; below that the panel goes under the text, as in
 * the artboard's wrapping layout. Under the text the panel is only as tall as the mascot,
 * so it gets more top padding to fit the aside.
 */
export function NotFoundView() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-black">
      <header className="flex flex-wrap items-center justify-between gap-4 p-4 nav:px-12 nav:pt-8 nav:pb-8">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-s text-black no-underline focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-cta"
        >
          <LogoMark />
          <span className="text-[24px] leading-[1.3] font-bold">Pinbox</span>
        </Link>
        {/* Screen readers hear "Erro 404" right before the heading instead (D181). */}
        <span
          aria-hidden="true"
          className="text-[13px] font-bold tracking-[0.12em] uppercase [font-family:var(--font-mono-label)]"
        >
          {notFoundCopy.label}
        </span>
      </header>

      <main className="flex flex-auto flex-col gap-8 px-4 pb-4 nav:px-12 nav:pb-12 wide:flex-row">
        <section
          aria-labelledby="nao-encontrado"
          className="flex min-w-0 flex-col wide:flex-[1_1_560px] justify-center gap-8 pt-6"
        >
          <div aria-hidden="true" className="flex gap-4 py-2 pl-2 nav:gap-5">
            {DIGITS.map((d, i) => (
              <PostItDigit
                key={i}
                {...d}
                className="size-[min(112px,calc((100vw-64px)/3))] nav:size-[168px]"
              />
            ))}
          </div>
          <div>
            <p className="sr-only">{notFoundCopy.hiddenError}</p>
            <h1 id="nao-encontrado" className={`m-0 flex flex-col gap-0.5 text-black ${LINE_SIZE}`}>
              <span className="text-(length:--nf-line) leading-[0.95] font-normal italic [font-family:var(--font-serif-italic)] nav:text-[76px]">
                {notFoundCopy.heading[0]}
              </span>{" "}
              <span className="text-(length:--nf-line) leading-none font-extrabold tracking-[-0.03em] [font-family:var(--font-grotesque)] nav:text-[72px]">
                {notFoundCopy.heading[1]}
              </span>{" "}
              <span className="self-start text-(length:--nf-line) leading-[1.15] font-normal [font-family:var(--font-shrikhand)] nav:text-[76px]">
                <span className="rounded-[12px] bg-primary px-3.5 box-decoration-clone">
                  {notFoundCopy.heading[2]}
                </span>
              </span>
            </h1>
          </div>
          <p className="m-0 max-w-[520px] text-[18px] leading-normal">{notFoundCopy.text}</p>
          <div className="flex flex-col gap-4 nav:flex-row nav:flex-wrap nav:items-center">
            <Link href={routes.board} className={`${BUTTON} bg-black text-white`}>
              <ChevronLeftIcon size={18} />
              {notFoundCopy.backToBoard}
            </Link>
            <Link href="/" className={`${BUTTON} border-2 border-black bg-white text-black`}>
              {notFoundCopy.home}
            </Link>
          </div>
        </section>

        <div className="flex min-w-0 flex-col wide:flex-[1_1_520px] items-center justify-center overflow-hidden rounded-[24px] bg-tertiary px-6 pt-36 pb-6 nav:px-12 nav:pt-24 nav:pb-8 wide:pt-10">
          {/* The aside and the arrow sit relative to the mascot, as in the artboard, so the
              arrow finds its head whether the panel is beside the text or below it. */}
          <div className="relative w-full max-w-[280px] nav:max-w-[460px]">
            <Mascot pose="404" decorative eager size={460} className="h-auto w-full" />
            {/* Flavor only: the paragraph already says it (§6). */}
            <p
              aria-hidden="true"
              className="absolute -top-[120px] left-0 m-0 w-[280px] -rotate-6 text-[34px] leading-[1.05] font-semibold [font-family:var(--font-hand)] nav:-top-[47px] nav:-left-[48px]"
            >
              {notFoundCopy.aside}{" "}
              <span className="whitespace-nowrap">{notFoundCopy.asideEnd}</span>
            </p>
            <HandArrow className="absolute -top-[44px] left-[16px] nav:top-[27px] nav:left-[62px]" />
          </div>
        </div>
      </main>
    </div>
  );
}
