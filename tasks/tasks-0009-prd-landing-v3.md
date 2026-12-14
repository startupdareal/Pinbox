# Tasks: Pinbox v9 — landing page with the new video and the new features

Source: [`0009-prd-landing-v3.md`](0009-prd-landing-v3.md) · Builds on [`tasks-0003`](tasks-0003-prd-landing-video.md) (the landing page with video) and every decision up to D220 · Design: the artboard "Login — versão com vídeo" in the design artifact, plus `design/landing-v3-reference.png` · Branch: `feat/landing-v3`, from `feat/board-suggestions` (PR #7), so the page ships together with or after PRD 0008 (D225).

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (`AGENTS.md`).

Hard rules:
- Don't re-encode or edit the video, poster or captions.
- No new auth code or scopes: sign-in, its buttons, server action and notices stay as they are.
- No secrets in commits.

## Relevant Files

### Video data (task 1)

- `public/video/pinbox-reel-v3.mp4`, `pinbox-reel-v3-poster.jpg`, `pinbox-reel-v3.pt-BR.vtt` (already here, untracked): committed as they are. Checked while planning: 59.82 s, `faststart` (the index comes before the video data); 23 cues, in order, no overlaps, the last ending at 58.73 s.
- `public/video/pinbox-reel.mp4`, `pinbox-reel-poster.jpg`, `pinbox-reel.pt-BR.vtt`: deleted (req. 2, D221).
- `src/components/auth/landing-video.ts`: `VIDEO`, a new `VIDEO_DURATION` (59.8), the seven `CHAPTERS`, `FEATURE_SEEKS`, `PLAY_LABELS`; `TRANSCRIPT` removed.
- `src/components/auth/landing-video.test.ts`: chapters against the new cues, everything inside 59.8 s, feature seeks inside their chapters, the `.vtt` is valid with no overlaps; the transcript test removed.
- `tests/assets/landing-video.test.ts`: the new file names, plus the video's real length read from the MP4 header (≥ 59.8 s, so no chapter points past the end).
- `src/proxy.test.ts`: the static-file paths it checks get the new names (the matcher itself doesn't change).

### Page (task 2)

- `src/components/auth/LandingView.tsx`: "Ver em 1 minuto", the fourth pain card, the 1 → 2 → 4 grids, the new section, `bg-gray-400` on both gray sections.
- `src/components/auth/FeatureCard.tsx` (new, server): icon tile, optional tag, H3, text, and the `VideoSeekButton`.
- `src/components/auth/LandingVideo.tsx`: the transcript `<details>` removed.
- Comments that say "55 segundos": `LoginCta.tsx`, `VideoSeekButton.tsx`.
- Tests: `LandingView.test.tsx`, `LandingVideo.test.tsx`.

### Analytics (task 3)

- `src/lib/funnel.ts`: `VIDEO_COMPLETE_SECONDS` = 54.
- `src/components/auth/FunnelBeacon.test.tsx`.
- `design-changes.md` (not committed): the release note for the admin funnel's "completed" rate.

### Checks (task 4)

- The whole suite, `pnpm build`, `pnpm check:fonts`, axe on `/entrar`, the browser pass.

## Decisions (Open Questions, gaps, and changes to D1–D220)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### From the PRD (copied)

| # | Decision |
| --- | --- |
| D221 | The new video, poster and captions get new file names (`-v3`), and the old files are deleted, to avoid stale caches. |
| D222 | The transcript under the video is removed, as in the design. The captions remain the text alternative. |
| D223 | "Soa familiar?" and the new section use `bg-gray-400` (`#F3F3F3`) instead of `bg-gray-300` (`#F9F9F9`). |
| D224 | VIDEO_COMPLETE fires at 54 s, the start of the closing line in the new video. |

### Open Questions in the PRD

| # | Question | Answer |
| --- | --- | --- |
| D225 | Release order: the page shows "Quem ainda não respondeu" (PRD 0005) and "Quadros sugeridos pela IA" (PRD 0008). (OQ 1) | Ship together with or after 0008 (PRD default), without a flag. PRD 0005 is in PR #4 and PRD 0008 in PR #7; neither is merged. This branch starts from `feat/board-suggestions` and its PR targets it, so it can only merge after both. If 0008 had to wait while this page shipped, the AI card would need a flag: that would be a new decision. |
| D226 | Accessibility without the transcript (WCAG 1.2.3). (OQ 2) | Accept it (PRD default): the captions cover the narration, and the four feature cards and three steps describe every scene, including "O Pinbox não envia nada". Flagged for the accessibility checklist before launch. |
| D227 | When do the "Novo" tags go? (OQ 3) | 60 days after both features are live in production, in a later PRD (PRD default). Nothing in the code expires them. |

### Gaps the PRD leaves open

| # | Gap | Decision |
| --- | --- | --- |
| D228 | Req. 13 asks for two columns "from the page's medium breakpoint" and four "from `nav:`", but the page's only breakpoints are `nav:` (800 px) and `wide:` (1208 px). At 800 px, four cards would be 162 px wide, which is too narrow for a 22 px title next to a 56 px icon tile. | One column on phones, **two from `sm:` (640 px)** and **four from `xl:` (1280 px)**: Tailwind's own breakpoints, which this project keeps. At 1280 px each card is 282 px wide, the design's `minmax(280px, 1fr)` minimum, and at 1440 px all four sit on one row, as in the design. The same grid for "Soa familiar?" and the new section. The three steps keep `nav:grid-cols-3`. |
| D229 | The icons in the feature cards. | The app's own icons from `src/components/icons.tsx`: `HourglassIcon` (the Aguardando post-it's), `CalendarIcon`, `StatsIcon` and `MagicWand`. The calendar and the wand are the design's drawings; the hourglass and bar chart differ by a few strokes from the design's, and using the app's keeps the page and the product alike. Icons are 26 px (28 px for the wand), `aria-hidden` inside the tile. |
| D230 | Where the feature cards' data lives. | `FEATURE_SEEKS` in `landing-video.ts` holds the four times (36.3, 41, 45.3, 50) with their "m:ss" labels, next to `STEP_SEEKS`. The cards' texts stay in `LandingView.tsx`, like the pain cards. Each card's link reads "Ver no vídeo · m:ss", so the four links have different names; the accessible name gets no extra text, as with the step links. |
| D231 | The video's length in tests. | `VIDEO_DURATION` = 59.8 in `landing-video.ts`. The asset test reads the MP4 header's duration and checks the file is at least that long, so the chapters, the seeks and the last cue are checked against the real file. |
| D232 | The play overlay's accessible name (req. 5, found by axe in the browser, review point). | Req. 5's "Assistir ao vídeo do Pinbox, 1 minuto, com som" doesn't contain the visible "Veja em 1 minuto · com som", which fails WCAG 2.5.3 (Label in Name), as with "Agora não" in D220. The 55-second label had the same gap. The name is now **"Veja em 1 minuto, com som, o vídeo do Pinbox"**: the visible words first, then what it plays. "Assistir de novo ao vídeo do Pinbox" already passes. A test checks every play label starts with its visible words. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

- The design's grids use `repeat(auto-fit, minmax(280px, 1fr))`, which gives three cards and one orphan between about 950 and 1250 px. The PRD asks for 1 → 2 → 4, so no orphan (D228).

## Tasks

- [x] 1.0 Video data
  - [x] 1.1 Commit the three `-v3` files as they are and delete the three old ones (req. 1–2, D221). Point `VIDEO` at the new names; the `<track>` keeps its attributes (req. 3). Update the paths in `tests/assets/landing-video.test.ts` and `src/proxy.test.ts`. Done: the `-v3` files are committed byte for byte and the old three deleted. `VIDEO` points at the new names, and the asset test now takes its file list from `VIDEO`; `src/proxy.test.ts` checks the new paths.
  - [x] 1.2 `VIDEO_DURATION` and the MP4 header check (D231). Done: `VIDEO_DURATION` = 59.8. The asset test reads the `mvhd` box (59.82 s) and checks it's between 59.8 and 60.3 s. It also checks the old files are gone.
  - [x] 1.3 The seven `CHAPTERS` (req. 7). Tests: each chapter starts at or before its first cue and less than 1 s before it, all inside 59.8 s (req. 8). `chapterAt` tests for the new times. `STEP_SEEKS` unchanged (req. 9), still tested in order and inside the video. Done: the seven chapters. The test finds each chapter's first cue by its opening words and checks it starts 0 to 1 s after the chapter. `chapterAt` tests cover the new boundaries. Player tests: the current chip at seven times, and the Agenda seek reads its time from `CHAPTERS`, no longer a fixed 38.
  - [x] 1.4 `FEATURE_SEEKS` (req. 16, D230), with a test that each one falls inside its chapter. Done: `FEATURE_SEEKS` keyed `awaiting`, `agenda`, `suggestions`, `stats`; a test checks each lands in its chapter by label.
  - [x] 1.5 `PLAY_LABELS.first`: "Veja em 1 minuto · com som" and "Assistir ao vídeo do Pinbox, 1 minuto, com som" (req. 5). Done: overlay text and name updated; "Assistir de novo" unchanged.
  - [x] 1.6 Remove `TRANSCRIPT` and its test (req. 10). Keep a test that the `.vtt` parses, its cues are in time order with no overlaps, and the last one ends before 59.8 s. Done: `TRANSCRIPT` and its test removed. The captions test checks `WEBVTT`, 23 cues, no empty text, each ending after it starts, no overlaps, and the last ending before 59.8 s.
- [x] 2.0 Page
  - [x] 2.1 The transcript `<details>` comes out of `LandingVideo.tsx` (req. 10, D222). Done with 1.6, since removing `TRANSCRIPT` broke the `<details>`: the transcript is gone from `LandingVideo.tsx`, with a test that there's no `<details>` and no "Ler a transcrição do vídeo".
  - [x] 2.2 "Ver em 1 minuto" on the hero's secondary button (req. 4); the sticky notes on the frame stay (req. 6). Comments that say 55 s updated. Done: the button reads "Ver em 1 minuto" and still seeks to 0:00; the sticky notes are untouched. Comments in `LandingView.tsx`, `LoginCta.tsx` and `VideoSeekButton.tsx` updated.
  - [x] 2.3 "Soa familiar?": `bg-gray-400` (req. 11, D223), the fourth card (req. 12), the 1 → 2 → 4 grid (req. 13, D228). Done: `bg-gray-400`, the fourth card ("Com o Pinbox," in bold, like the others), and a shared `cardGrid` = `grid gap-6 sm:grid-cols-2 xl:grid-cols-4`.
  - [x] 2.4 `FeatureCard` (req. 15, D229): white, 12 px radius, 28 px padding, the card shadow, 14 px gap; the 56 px icon tile; the optional tag ("Novo" orange, "Novo · IA" purple with white text, plain text: req. 17); H3 22 px semibold; 16 px text; the `VideoSeekButton` pinned to the bottom. Done: `FeatureCard.tsx`, a server component: `rounded-m bg-white p-7 shadow-card gap-3.5`, `size-14 rounded-m` tile, tag `rounded-full px-2.5 text-body-xss font-bold`, H3 `font-display text-[22px] leading-[1.3] font-semibold` (no 22 px token), `text-body-m`, and the step links' `VideoSeekButton` style plus `mt-auto`.
  - [x] 2.5 The new section "E o quadro continua trabalhando por você" between the three steps and the trust section (req. 14–16): `aria-labelledby="more-h"`, `bg-gray-400`, the same inner width and padding, the subtitle, and the four cards in a `<ul>` with the 1 → 2 → 4 grid and `gap-6`. Done: the section sits between the steps and trust. Tiles: dashed black border on white (`HourglassIcon` 26), `bg-primary` (`CalendarIcon`), `bg-gray-400` (`MagicWand` 28), `bg-black text-primary` (`StatsIcon`, lime through `currentColor`). Tags: "Novo" `bg-secondary`, "Novo · IA" `bg-cta text-white`.
  - [x] 2.6 Tests: the labels, the four pain cards, the section's place and heading, each card's link seeks to its time (`play(at, { scroll: true })`), the tags are plain text, the backgrounds, no transcript; axe on the page. Done: `LandingView.test.tsx` +4 (the H2 and H3 order, the four pains and their grid, the section's place, cards, links and `mt-auto`, plain-text tags only on cards 1 and 3, hidden icons); axe still clean. `LandingVideo.test.tsx`: the four feature links seek to 36.3/41/45.3/50, scroll and play; the hero button's new name.
- [x] 3.0 Analytics
  - [x] 3.1 `VIDEO_COMPLETE_SECONDS` = 54 (req. 18, D224) and `FunnelBeacon.test.tsx`. VIDEO_PLAY and the event names don't change. Done: 54 in `src/lib/funnel.ts`, with a comment on why. `FunnelBeacon.test.tsx` checks 53.9 s sends nothing and 54 s sends VIDEO_COMPLETE. A new test in `landing-video.test.ts` checks 54 s is within 0.1 s of the cue "Pinbox." (53.94 s), which comes after the last chapter.
  - [x] 3.2 The release note line in `design-changes.md` (not committed): the admin funnel's "completed" rate is comparable only from the release date. Done: section 14 of `design-changes.md`, first line.
- [x] 4.0 Checks
  - [x] 4.1 The full run: prettier, typecheck, lint, unit, ui, db, `pnpm build`, `pnpm check:fonts`. Done: prettier on the branch's files, typecheck, lint, unit + ui 136 files / 1850 tests, db 48 / 436, `check:fonts`, `pnpm build` exit 0. Run again after D232: see 4.4.
  - [x] 4.2 axe on `/entrar` in the browser. Done: axe-core in the dev server's page, at 1440 and 320 px: one violation, `label-content-name-mismatch` on the play overlay, fixed (D232); then 0 at both widths. One "incomplete" contrast check at 1440 px is the decorative "Desde ontem" note (black on lime, about 17:1, `aria-hidden`, unchanged).
  - [x] 4.3 A pass at 1440 and 320 px with the sound on: each of the seven chapters and each of the seven "Ver no vídeo" links (three steps, four features) lands on its scene, the captions match the narration, and the play overlay and "Assistir de novo" work. Sign-in buttons unchanged. Done in the browser pane, except listening: I can't hear the audio. Owner: one pass with sound, to check the narration matches the captions. Checked at 1440 px: the `-v3` video, poster and captions load. Each of the seven chips seeks to its time, plays unmuted with no scroll, and the caption showing is that chapter's first line. Each of the seven "Ver no vídeo" links (0:18, 0:23, 0:32, 0:36, 0:41, 0:45, 0:50) scrolls the video to the center of the screen and plays the right scene. At the end the overlay says "Assistir de novo"; funnel calls answer 204. Both grids: four 304 px cards in a row at 1440 px, all links 28 px from the card's bottom; at 320 px one 288 px column and no horizontal overflow. No transcript. The sign-in buttons are unchanged.
  - [x] 4.4 `design-changes.md` section 14 (not committed), and the PR description. Done: section 14 of `design-changes.md` (the 54 s funnel note, the grids, the icons, D232, no transcript). After D232: unit + ui 1851 tests pass and `pnpm build` exits 0. PR description drafted for `feat/landing-v3` → `feat/board-suggestions`.
