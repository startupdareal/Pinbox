// The 404 page's display fonts (PRD 0007 req. 10–11). Self-hosted by next/font at build time:
// the browser never asks Google for them. Import this module from src/app/not-found.tsx
// only, so no other page downloads them (tests/guards/display-fonts.test.ts, D173). The
// rest of the product stays on Inter: don't reuse these elsewhere without a design decision.
//
// `preload: false` on all six (D173): this module is part of every page, because the root
// not-found is, and preloading put the six files in the Link header of every page in the app
// while the 404 itself got none. Without it no other page fetches them: a browser downloads
// a font file only when some text uses its family.
//
// Each fallback keeps the page readable if a font fails, with the same sizes and line
// heights; next/font also adds a metric-matched fallback face to limit the layout shift.

import {
  Bricolage_Grotesque,
  Caveat,
  Instrument_Serif,
  Permanent_Marker,
  Shrikhand,
  Space_Mono,
} from "next/font/google";

/** The "404" digits on the post-its. */
const marker = Permanent_Marker({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-marker",
  fallback: ["cursive"],
});

/** "Desculpa," */
const serifItalic = Instrument_Serif({
  weight: "400",
  style: "italic",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-serif-italic",
  fallback: ["Georgia", "serif"],
});

/** "mas não tem" */
const grotesque = Bricolage_Grotesque({
  weight: "800",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-grotesque",
  fallback: ["var(--font-inter)", "system-ui", "sans-serif"],
});

/** "nada aqui." */
const shrikhand = Shrikhand({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-shrikhand",
  fallback: ["var(--font-inter)", "system-ui", "sans-serif"],
});

/** The handwritten aside next to the mascot. */
const hand = Caveat({
  weight: "600",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-hand",
  fallback: ["cursive"],
});

/** "ERRO 404 · PÁGINA NÃO ENCONTRADA" in the header. */
const monoLabel = Space_Mono({
  weight: "700",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-mono-label",
  fallback: ["monospace"],
});

/** Put on the 404's outer element: declares the six CSS variables for everything inside. */
export const displayFontVariables = [marker, serifItalic, grotesque, shrikhand, hand, monoLabel]
  .map((font) => font.variable)
  .join(" ");
