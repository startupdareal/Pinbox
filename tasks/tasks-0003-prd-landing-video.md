# Tasks: Pinbox v3 — landing page with the launch video

Source: [`0003-prd-landing-video.md`](0003-prd-landing-video.md) · Builds on [`tasks-0001-prd-pinbox-mvp.md`](tasks-0001-prd-pinbox-mvp.md) and [`tasks-0002-prd-pinbox-v2.md`](tasks-0002-prd-pinbox-v2.md) (D1–D53 still apply unless changed below) · Same stack.

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (AGENTS.md): for this work, `app/api-reference/file-conventions/public-folder.md`, `app/api-reference/config/next-config-js/headers.md` and the metadata guide.

Hard rules: sign-in, scopes and the session don't change, and every Google button submits the existing `signInWithGoogle` action; the Gmail read-only guard and the Calendar guard keep passing; the video never autoplays and sound starts only after a click; native `<video>` only (no player library, no third-party embed); no secrets in commits.

## Relevant Files

### Static files and config

- `public/video/pinbox-reel.mp4`, `pinbox-reel-poster.jpg`, `pinbox-reel.pt-BR.vtt`: already in the repo (checked: 55.0 s, 1280×720, H.264 + AAC, 4.2 MB, `faststart`).
- `next.config.ts`: a `headers()` rule for a long cache on `/video/:path*` (Next serves `public/` with `max-age=0` by default).
- `src/proxy.ts`: no change expected. Its matcher already skips paths with a file extension, so `/video/*` needs no session. A test pins this.
- `tests/assets/landing-video.test.ts` (new): the three files exist.

### Page and components

- `src/app/entrar/page.tsx`: renders `LandingView` instead of `LoginView`; adds the meta description. The redirect, `?error=` notices, "disconnected" status and the static shell + `<Suspense>` pattern stay.
- `src/components/auth/LandingView.tsx` (new, server; replaces `LoginView.tsx`): header, hero, "Soa familiar?", three steps, trust with the permissions block, final band. Takes `cta` as `LoginView` does today.
- `src/components/auth/LoginCta.tsx`: the notices move directly above the hero buttons; button label from a prop.
- `src/components/auth/LandingVideoProvider.tsx` (new, client): the `<video>` ref and `play(at?, { scroll? })`.
- `src/components/auth/LandingVideo.tsx` (new, client): frame, overlay, captions track, sticky notes, chapters, transcript.
- `src/components/auth/VideoSeekButton.tsx` (new, client): "Ver em 55 segundos" and the three "Ver no vídeo" links.
- `src/components/auth/landing-video.ts` (new): chapters, step times and the transcript, in one place (not a client module, so the server page can read them: `page-metadata.test.ts` rule).
- `src/components/auth/GoogleSignInButton.tsx`, `PendingGoogleButton.tsx`: the new labels (both already take one: `children` and `label`).
- `src/components/auth/LoginView.tsx` (+ test): removed once `LandingView` covers it; `CAN` and `NEVER` move with it.
- `src/app/globals.css`: tokens only if a size repeats (D67).

### Tests

- `src/components/auth/LandingView.test.tsx` (replaces `LoginView.test.tsx`): H1, permissions block with every `CAN`/`NEVER` item, notices above the buttons, every Google button submits the form, pending label, axe on the whole page.
- `src/components/auth/LandingVideo.test.tsx` (new): stubs `HTMLMediaElement` `play`, `pause`, `currentTime`, `readyState`.
- `src/proxy.test.ts`: `/video/pinbox-reel.mp4` is not sent to sign-in.

## Decisions (Open Questions and review points)

Each one is the simplest reasonable option, or the owner's answer from the PRD review (2026-12-12). Change any of them before we reach the task that uses it.

| #   | Question | Decision |
| --- | --- | --- |
| D54 | "Até 90%", "4h 52min" and "142 e-mails → 6 post-its" (OQ 1, CONAR) | **Kept as in the design** (owner, 2026-12-12: "keep the claim"). Not labeled "Exemplo"; no change to the page, the notes or the video. |
| D55 | Landing page at `/` (OQ 2) | **Waiting for the owner.** Today's behavior stays: `/` redirects to `/quadro`, then to `/entrar` when signed out. |
| D56 | "Ver a demonstração" link (OQ 3) | **Waiting for the owner.** Not built (PRD non-goal). |
| D57 | 1080p video (OQ 4) | Only the 720p file, one `src`. No second `<source>`. |
| D58 | "Nada muda no seu Gmail sem a sua confirmação" (OQ 5) | **Waiting for the owner.** The design's wording stays. |
| D59 | "Seu primeiro quadro fica pronto em minutos" and "Sem cadastro" while a new user must still connect an AI before any post-it appears (D2) | **Kept as written** (owner). The landing page doesn't mention the AI setup; the board's "Conecte uma IA" card handles it after sign-in. |
| D60 | "Você escolhe a IA. Use o provedor que preferir, ou um modelo rodando na sua própria máquina." A hosted Pinbox server can't reach a model on the visitor's computer | **Removed** (owner): the item says "**Você escolhe a IA.** Use o provedor que preferir." |
| D61 | "As datas entram sozinhas na sua agenda", "monta sua agenda" and the narration's "viram compromissos na agenda" | **Kept.** "Agenda" means Pinbox's own Agenda, a calendar of its own that never connects to Google Calendar (owner; v2 hard rule and the Calendar guard). No copy change. |
| D62 | `pinbox.app` in the narration and the browser mock-up | A **mock** domain, not owned (owner). Nothing on the page links to it. It appears only where the narration says it: the video, its captions and the transcript (which must repeat the narration). |
| D63 | Google "G" on the small black header button (PRD §6 says every Google button keeps the full-color G; req. 5 and the design show none) | **No G on the header button** (owner: the current color scheme is fine). The hero and final-band buttons keep the full-color G (`GoogleGLogo`). |
| D64 | Hero "Ver em 55 segundos" vs. overlay "Veja em 55 segundos · com som" | **"Ver"** everywhere (owner): the overlay says "Ver em 55 segundos · com som". The `aria-label` stays "Assistir ao vídeo do Pinbox, 55 segundos, com som". |
| D65 | Transcript source (req. 13 names both the design and the `.vtt`) | The `.vtt` cues are the source, grouped into the four paragraphs the design shows, kept in `landing-video.ts`. A test checks every cue's text appears in the transcript, so the two can't drift. |
| D66 | Video cache (Tech. §7) | `Cache-Control: public, max-age=31536000, immutable` on `/video/:path*` via `headers()` in `next.config.ts`. A changed video gets a new file name (PRD). |
| D67 | Sizes without a token (76 px H1, 22 px subtitle, 112 px play circle, 20 px frame radius…) | Arbitrary Tailwind values in the component where a size appears once; a new token only if it repeats on the page. |
| D68 | Chapter and step times vs. the captions | Kept as in the PRD (checked against the `.vtt`: "Conheça o Pinbox" cue at 15.4 s, outro "Pinbox." at 48.15 s). Times live in one table in `landing-video.ts`. |

### Changes to D1–D53

| #   | What v3 changes |
| --- | --- |
| —   | None. The landing page only changes `/entrar`'s content. |

## Tasks

- [x] 1.0 Static files: served without a session, cached, and tested
  - [x] 1.1 Read `public-folder.md` and `headers.md`. Add the `headers()` rule for `/video/:path*` (D66).
    - Done: `next.config.ts` gains `headers()` with one rule: `/video/:path*` gets `Cache-Control: public, max-age=31536000, immutable` (the guide: Next serves `public/` with `max-age=0`, and headers are checked before `public/` files). Checked on the dev server signed out: the MP4, poster and `.vtt` answer 200 with the header and the right types (`video/mp4`, `image/jpeg`, `text/vtt`); a range request answers 206, so seeking works; `/entrar` keeps `no-store`.
    - Tests: `tests/config/video-cache.test.ts` (only `/video/:path*` sets `Cache-Control`, with the year-long value).
    - Relevant files: `next.config.ts`, `tests/config/video-cache.test.ts`.
  - [x] 1.2 `tests/assets/landing-video.test.ts`: the three files exist (and the `.vtt` starts with `WEBVTT`).
    - Done: one case per file checks it exists, isn't empty and is the kind it claims: the MP4 has `ftyp` at byte 4, the poster starts with the JPEG marker `FF D8 FF`, the captions start with `WEBVTT` (a BOM allowed). A fourth case proves the check reports a missing or mislabeled file; a renamed poster also made the real case fail with "is missing" (tried on a throwaway copy of the test, then removed).
    - Tests: `tests/assets/landing-video.test.ts` (unit project).
    - Relevant files: `tests/assets/landing-video.test.ts`.
  - [x] 1.3 `src/proxy.test.ts`: `/video/pinbox-reel.mp4` passes without a session. Check in the browser that the MP4, poster and `.vtt` load signed out, and the cache header in `pnpm build && pnpm start`.
    - Done: no proxy change was needed: its matcher already skips any path ending in a file extension. The matcher test now lists the three video files among the paths it skips. In the browser pane, signed out (`/entrar` rendered, no redirect), with `fetch(…, { credentials: "omit" })` and a real `<video>` + `<track>`: all three files 200; the video loads its metadata (55 s, 1280×720), the captions track loads 20 cues ("142 e-mails desde ontem." first), the poster decodes at 1280×720. On a production build (`next start` on port 3001, stopped afterwards): the three files carry `public, max-age=31536000, immutable` and their types, a range request answers 206, and `/entrar` stays `no-store`.
    - Tests: `src/proxy.test.ts` (matcher skips `/video/*`).
    - Relevant files: `src/proxy.test.ts`.

- [x] 2.0 Button labels
  - [x] 2.1 `GoogleSignInButton` and `PendingGoogleButton`: pass "Continuar com o Google" (hero, final band) and "Entrar com o Google" (header); "Tentar de novo" and "Abrindo o Google…" stay. A white variant for the final band and a small black variant without the G for the header (D63).
    - Done: `GoogleSignInButton` gains `variant`: `login` (default, today's 72 px sign-in card button, classes unchanged), `hero` (64 px, black, G on a white tile), `light` (64 px, white, G on a gray tile, for the final black band) and `header` (44 px, 12 px radius, 16 px bold, black, no G: D63). The arrow stays only on `login`. `PendingGoogleButton` and `LoginCta` pass `variant` and `className` through; `LoginCta` takes `label` (default "Entrar com Google") and exports `RETRY_LABEL`, which always wins after a failed attempt. Nothing uses the new variants yet, so `/entrar` renders the same button (checked in the live HTML). Each form still submits `signInWithGoogle`.
    - Tests: existing auth tests, the guards (141) and the full unit + ui run (1392) pass; label and variant tests come in 2.2.
    - Relevant files: `src/components/auth/GoogleSignInButton.tsx`, `PendingGoogleButton.tsx`, `LoginCta.tsx`.
  - [x] 2.2 Tests for each label, the pending label and the retry label.
    - Done: new `GoogleSignInButton.test.tsx` (14 cases): `login`, `hero` and `light` show the full-color G, hidden from screen readers; `header` has no G and the PRD's size (D63); hero black and light white at 64 px; the arrow only on `login`; a caller's class is added. Through `LoginCta`: "Continuar com o Google" (hero, light) and "Entrar com o Google" (header) each submit the form; the default label is unchanged; after `gmail-declined` or `failed` the button says "Tentar de novo" whatever label is passed; while the action is pending it says "Abrindo o Google…", is disabled and `aria-busy`, and keeps its look. Checked the tests catch a regression: with the retry label ignored and a G on the header button, 3 cases failed; both files were restored and pass.
    - Tests: `src/components/auth/GoogleSignInButton.test.tsx`.
    - Relevant files: `src/components/auth/GoogleSignInButton.test.tsx`.

- [x] 3.0 `LandingView`: the static sections
  - [x] 3.1 Header (logo, small "Entrar com o Google"; no "Leva menos de 1 minuto") and hero (eyebrow, H1 with the lime "controle" and no orphan "inbox.", subtitle with the orange underline, two buttons, note). Notices from `LoginCta` directly above the buttons (req. 7).
    - Done: header with the logo and the small black header button (no G, no tag); hero with the eyebrow bar, the H1 (lime "controle", a line break after it from `nav` up, and "sua inbox." kept on one line), the subtitle with the 4 px orange underline, the two 64 px buttons and the note. `LoginCta` takes an `aside` (the hero's "Ver em 55 segundos") and puts its notices above both buttons, on cream with a black border so they stand out on white.
  - [x] 3.2 "Soa familiar?" with the three cards.
    - Done: three white cards on `#F9F9F9`, quote in `content-l`, a gray divider, then "**Com o Pinbox,**…".
  - [x] 3.3 "Do caos ao quadro em três passos" as an ordered list (step links come in 4.0).
    - Done: an `<ol>` of three steps, each with the 48 px lime number, an H3 and its text.
  - [x] 3.4 Trust section with the four items (D60) and the permissions block that reuses `CAN` and `NEVER` (req. 19).
    - Done: title and line on the left; the four check items in a two-column grid (the AI item without the local model, D60); under them the permissions block (1 px `#DDDDDD` top border, 14 px): "Permissão pedida: … (`gmail.readonly`)", then "Ele pode:" and "Ele nunca:" as inline lists of `CAN` and `NEVER` (one list item each, so screen readers still read them as lists).
  - [x] 3.5 Final black band with the white "Continuar com o Google" button.
    - Done: black band, white H2 with the lime "segundo emprego", the text, the white `light` button and the gray note.
  - [x] 3.6 `page.tsx` renders `LandingView`; meta description; title stays "Entrar com Google · Pinbox". Remove `LoginView` once nothing uses it.
    - Done: `page.tsx` renders `LandingView`, and its Suspense fallback and URL-reading part render `LandingHeroCta`; meta description added, title unchanged ("Entrar com Google · Pinbox"). `LoginView.tsx` and its test removed; `CAN` and `NEVER` moved to `LandingView.tsx`. The `login` button look (only `LoginView` used it) removed too, so `hero` is the default. `/entrar` still builds as a static shell with the form streamed in.

- [x] 4.0 Video, client side
  - [x] 4.1 `landing-video.ts`: chapters, step times, transcript paragraphs (D65, D68).
    - Done: `landing-video.ts` holds the file paths, `CHAPTERS`, `chapterAt()` (50 ms slack after a seek), `STEP_SEEKS`, the overlay labels and `TRANSCRIPT` as cues grouped into the design's four paragraphs. The transcript follows the captions ("142 e-mails…"), not the design's spelled-out "Cento e quarenta e dois" (D65).
  - [x] 4.2 `LandingVideoProvider` with `play(at?, { scroll? })`: waits for `loadedmetadata` when `readyState < 1`, sets `muted = false`, catches a rejected `play()` and shows the overlay again; smooth scroll, instant with reduced motion.
    - Done: `LandingVideoProvider` keeps `started`, `ended` and `blocked`. `play()` scrolls first if asked (smooth, `instant` with reduced motion), sets `currentTime` now or on `loadedmetadata`, unmutes, and calls `play()` inside the click so sound is allowed; a rejected or throwing `play()` sets `blocked`, which shows the overlay; the `playing` event clears it.
  - [x] 4.3 `LandingVideo`: frame, native `<video>` (`preload="metadata"`, `playsInline`, captions `<track>`), overlay button (play / "Assistir de novo"), `controls` only after the first play.
    - Done: 1160 px frame, 20 px radius, the design's shadow; `<video>` with `src`, `poster`, `preload="metadata"`, `playsInline`, the captions track, `controls` only once started. The overlay is a `<button>` (lime circle, gradient, black label) with "Ver em 55 segundos · com som" or, after `ended`, "Assistir de novo", which restarts at 0. Its focus ring is drawn 8 px inside, because the frame clips anything outside it. The circle is 64 px on phones and 112 px from `nav` up.
  - [x] 4.4 Sticky notes (decoration, `aria-hidden`, no rotation with reduced motion, hidden below `nav`).
    - Done: lime note top left and cream note on the right, `aria-hidden`, `pointer-events-none`, `motion-reduce:rotate-0`, shown only from `nav` up.
  - [x] 4.5 Chapters `nav` with `aria-current` from `timeupdate`, re-rendering only when the chapter changes.
    - Done: five 40 px pills with a 44 px hit area in `<nav aria-label="Capítulos do vídeo">`; a click seeks and plays without scrolling; once started, the chapter at the current time is black with `aria-current="true"`. `timeupdate` sets the chapter index, and React skips a render when it is unchanged.
  - [x] 4.6 Transcript `<details>` with the rotating chevron.
    - Done: native `<details>`, summary "Ler a transcrição do vídeo" with a chevron that turns 90° (no transition with reduced motion), four paragraphs on `#F9F9F9`.
  - [x] 4.7 `VideoSeekButton`: "Ver em 55 segundos" (0 s) and the three step links (18, 23.6, 32 s), scrolling the video into view.
    - Done: `VideoSeekButton` calls `play(at, { scroll: true })`: "Ver em 55 segundos" at 0 and "Ver no vídeo · 0:18 / 0:23 / 0:32" at 18, 23.6 and 32 s, link-style with the play icon and the 2 px orange underline.

- [x] 5.0 Responsive, reduced motion, metadata and accessibility
  - [x] 5.1 Below `nav`: H1 at `heading-h2`, stacked full-width hero buttons, no sticky notes, edge-to-edge video with 16 px padding, one-column cards and steps, wrapping chapters.
    - Done, checked at 375 px: H1 50 px, stacked full-width buttons, no notes, video 343 px wide (16 px margins), one-column cards and steps, wrapping chapters, no sideways scrolling.
  - [x] 5.2 Focus ring (purple `#8443D8`, 3 px, 3 px offset) on every control; heading order (one H1, H2 per section, H3 for steps).
    - Done: the page sets `--focus-ring` to purple and every `:focus-visible` to 3 px with a 3 px offset (checked in the browser: `3px solid rgb(132, 67, 216)`). One H1, an H2 per section, H3 for the steps (tested).
  - [x] 5.3 axe on the whole page; keyboard-only pass.
    - Done: axe on the whole page (with an error notice showing) passes; keyboard: Tab reaches the header button, both hero buttons, the play overlay, the chapters, the transcript and the step links, each with the purple ring.

- [x] 6.0 Tests and the manual check
  - [x] 6.1 `LandingView.test.tsx` (replacing `LoginView.test.tsx`): H1, every `CAN`/`NEVER` item, notices above the buttons, every Google button submits the form, pending label, axe.
    - Done: `LandingView.test.tsx` (14 cases), replacing `LoginView.test.tsx`: one H1 and the heading order; "sua inbox." kept together; `CAN` and `NEVER` item by item and `gmail.readonly`; every forbidden action covered; the D58/D60 trust wording; three Google buttons with their labels, each submitting the form; the pending label only on the clicked button; error and "disconnected" notices in the hero, above both buttons; the steps' three video links; decoration hidden; no links anywhere (D62); axe.
  - [x] 6.2 `LandingVideo.test.tsx`: overlay before and after play, `controls` after the first play, each chapter seeks, `aria-current` follows the time, "Assistir de novo" on `ended`, "Ver em 55 segundos" seeks to 0, each step link seeks, a rejected `play()` brings the overlay back, `<track>` points at the `.vtt`, transcript holds every cue (D65).
    - Done: `LandingVideo.test.tsx` (19 cases) with `play`, `pause`, `currentTime`, `readyState` and `scrollIntoView` stubbed: the video's attributes and track; no play and no controls before a click; a click unmutes, hides the overlay, shows controls; each chapter seeks without scrolling; `aria-current` follows `timeupdate`; "Assistir de novo" on `ended` restarts at 0; "Ver em 55 segundos" scrolls to the middle and seeks to 0; each step link; instant scroll with reduced motion; the seek waits for `loadedmetadata` while `play()` runs at once; a refused `play()` brings the overlay back, and it clears on `playing`; the transcript. Plus `landing-video.test.ts` (unit): the transcript equals the `.vtt` cues in order, chapter times against the narration, ordered times inside 55 s, `chapterAt`. Checked the tests catch regressions: adding `autoPlay`, dropping the refused-play recovery or seeking before the metadata each failed a test; the files were restored.
  - [x] 6.3 Full checks (typecheck, lint, format, unit + ui, db, guards, build), then a manual check in the browser signed out: play with sound, chapters, captions, transcript, step links, keyboard only, phone width.
    - Done: typecheck, lint, unit + ui (1429), db (242, guards included) and `pnpm build` pass; Prettier is clean except the untracked kickoff files and `design-changes.md`, left as they are. In the browser, signed out, at 1440 px and 375 px: every section matches the design; a step link scrolled the video to the middle and played from 0:32 with sound and controls; "O quadro" took `aria-current` while it played; at the end "Assistir de novo" showed and restarted at 0:00; `?error=AccessDenied` put the notice above "Tentar de novo" and "Ver em 55 segundos"; no console errors from these loads. Smooth scrolling only runs while the browser pane is on screen (a hidden pane skips animations). Captions: the track loads its 20 cues (checked in 1.3); turning them on is in the native controls.
