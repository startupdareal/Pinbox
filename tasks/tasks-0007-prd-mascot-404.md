# Tasks: Pinbox v7 — The mascot and a fun 404 page

Source: [`0007-prd-mascot-404.md`](0007-prd-mascot-404.md) · Builds on [`tasks-0001`](tasks-0001-prd-pinbox-mvp.md) to [`tasks-0006`](tasks-0006-prd-admin.md) (D1–D166 still apply unless changed below) · Design: the artboards "Mascote" and "Erro 404 — página não encontrada" in the design artifact, plus `design/mascote-reference.png` and `design/404-reference.png` · Branch: `feat/mascot-404`, from `feat/admin` (the 404 meets the proxy's `/admin` rule, D129).

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (`AGENTS.md`).

Hard rules:
- The six SVGs in `public/mascot/` are generated: never edit them by hand. A changed file gets a new name.
- No request to Google Fonts from the browser: every font is self-hosted by `next/font` at build time.
- The display fonts load on the 404 page only. Every other page stays as it is.
- No secrets in commits. The Gmail read-only, Calendar, schema and admin privacy guard tests keep passing.

## Relevant Files

### Assets and the component (task 1)

- `next.config.ts`: a second `Cache-Control: public, max-age=31536000, immutable` rule, for `/mascot/:path*` (req. 1, D66).
- `tests/config/video-cache.test.ts`: now expects exactly two cached sources, `/video/:path*` and `/mascot/:path*`.
- `tests/assets/mascot.test.ts` (new): the six files exist, have their sizes and a `<title>`, and stay self-contained. Read-only checks, no edits.
- `src/components/brand/Mascot.tsx` (new): `pose`, `size`, `decorative`; the alt texts (req. 2); the usage rules in its doc comment (req. 3).
- `src/components/brand/Mascot.test.tsx` (new).
- `tests/guards/mascot-placement.test.ts` (new): the mascot is never imported by the admin area or by the account deletion and Gmail disconnect screens (req. 3).

### Fonts (task 2)

- `src/app/not-found-fonts.ts` (new): the six `next/font/google` fonts, their CSS variables and fallbacks (req. 10–11).
- `tests/guards/display-fonts.test.ts` (new): only `not-found-fonts.ts` loads these fonts, and only `src/app/not-found.tsx` imports it.
- `scripts/check-display-fonts.mjs` (new), `package.json` (`check:fonts`), `.github/workflows/ci.yml` (a step after the build): reads the built pages and fails if any page other than the 404 preloads or links a display font (D173).

### The page (task 3)

- `src/proxy.ts`, `src/proxy.test.ts`, `src/lib/routes.ts`: signed-out visitors reach the 404 for addresses that aren't the app's (D171).
- `tests/guards/protected-paths.test.ts` (new): every route folder under `src/app/(app)` is on the proxy's list.
- `src/app/not-found.tsx` (new): the root 404, its `metadata` (D175, D176).
- `src/components/not-found/NotFoundView.tsx` (new): header, the three post-its, the heading, the paragraph, the two links, the mascot panel. Copy in `notFoundCopy` in the same file.
- `src/components/not-found/PostItDigit.tsx`, `HandArrow.tsx` (new): inline SVGs (D178).
- `src/components/not-found/NotFoundView.test.tsx` (new), `src/app/not-found.test.tsx` (new).
- Unchanged on purpose: `src/app/(app)/conversa/[id]/not-found.tsx` and the demo's "Página não encontrada" (`src/demo/copy.ts`) (D168).

### Checks (task 4)

- `design-changes.md` (not committed): a section 12 for this PRD.

## Decisions (Open Questions, gaps, and changes to D1–D166)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### Open Questions in the PRD

| # | Question | Decision |
| --- | --- | --- |
| D167 | Mascot name (OQ 1) | **Waiting for the owner.** No name (PRD default). The alt texts say "Mascote do Pinbox", so a name later only changes copy. |
| D168 | Conversation and demo not-found pages (OQ 2) | They stay as they are, plain and in context (PRD default). |
| D169 | Signed-out wording (OQ 3) | Both buttons for everyone (PRD default); the page doesn't know who is signed in, so it stays static. Note: for a signed-out visitor both links end at `/entrar` (`/` redirects to `/quadro`, which sends them to sign in). |
| D170 | Where the mascot goes next (OQ 4) | **Waiting for the owner.** Out of scope here (§5). |

### Gaps the PRD leaves open

| # | Question | Decision |
| --- | --- | --- |
| D171 | Today the proxy sends **every** signed-out request it doesn't know to `/entrar`, so a signed-out visitor would never see the 404 (user story 2, the "renders signed out" test). | The proxy sends signed-out visitors to `/entrar` only for the app's own paths (a list exported from `routes.ts`: `/quadro`, `/quadros`, `/conversa`, `/contatos`, `/stats`, `/agenda`, `/configuracoes`). Anything else goes through and gets the 404. Security doesn't change: `requireUser()` still checks the session in every page and action, and the proxy was always a convenience. A guard test fails if a new folder under `src/app/(app)` is missing from the list. Side effect: signed-out `/admin` and any unknown address now look the same, which closes the gap noted on PR #4. |
| D172 | The usage rules say "never in the admin area", but non-staff opening `/admin` get the root 404 (D129). | They get the mascot 404, like any unknown address. The rule is about screens staff use; a different 404 there would give `/admin` away. Staff never see it in the admin area: `requireStaff()` only 404s people who aren't staff. |
| D173 | The root `not-found.tsx` is sent with **every** route (Next docs, not-found.js), and the font docs say where page and layout fonts are preloaded, but not not-found fonts. | **Checked in 2.2.** With the default `preload: true`, the build put all six files in the `Link` preload header of **every** prerendered page (143 KB per page), while the 404 itself got none (its static response has no `Link` header). So the six fonts use `preload: false`. Now every other page preloads Inter only, and the 404 loads its fonts when its text needs them (`display: "swap"`). What still ships everywhere: the fonts' `@font-face` rules, one 7 KB stylesheet (1.5 KB gzipped), because the root not-found is part of every route. That downloads no font file; 4.3 checks it in the browser. Keeping even that off other pages would take `global-not-found.js` (D174). `pnpm check:fonts` (a CI step after the build) fails if any other page preloads or links a display font file, or anything points at Google Fonts; it caught a planted `preload: true` on Caveat. |
| D174 | `not-found.tsx` or `global-not-found.js` | `src/app/not-found.tsx`. It's stable, renders inside the root layout (Inter, `globals.css`, the title template), and also handles `notFound()` calls such as `requireStaff()`'s. `global-not-found.js` is experimental, needs its own `<html>`, and only covers unmatched URLs. |
| D175 | `robots: noindex` | Next adds `<meta name="robots" content="noindex">` to every 404 by itself. We don't add a second one; a test checks there is exactly one. If the static build turns out not to include it, `metadata.robots = { index: false }` goes in. |
| D176 | Title | `metadata.title = "Página não encontrada"`; the root layout's template makes it "Página não encontrada · Pinbox". |
| D177 | How `Mascot` renders | `next/image` with `unoptimized` (the codebase has no `<img>` elements today, and Next's lint config warns on them), `width`/`height` from the file's ratio. The 404's mascot loads eagerly; the option name for that is checked in the `next/image` guide in 1.3. |
| D178 | The "404" post-its | As in the 404 artboard: each post-it is an inline SVG (a 168 px square in a `-4 -4 176 176` viewBox, 3 px black outline, a white fold drawn as its own triangle, a soft drop shadow) with the digit as SVG text in Permanent Marker (`var(--font-marker)`, falling back to `cursive`), so the digit scales with the square. The group is `aria-hidden`. |
| D179 | Avatar below 32 px (usage rule) | `<Mascot pose="avatar" size={n}>` with `n < 32` renders the post-it logo (`LogoMark`) instead. Tested. |
| D180 | Focus style | The page's two buttons and the logo link get the PRD's purple `#8443D8` 3 px outline. The rest of the app keeps its black 2 px ring. |
| D181 | The header label "ERRO 404 · PÁGINA NÃO ENCONTRADA" and the hidden "Erro 404" would both be read | The header label is `aria-hidden`; screen readers hear the hidden "Erro 404" right before the heading, as the PRD asks. |
| D182 | Heading read as one sentence | The three lines are spans inside one `<h1>`, with real spaces between them, so its text is exactly "Desculpa, mas não tem nada aqui.". Tested. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

None found so far. The reference picture matches the PRD's copy, sizes and layout. Anything found while building goes here and in `design-changes.md`.

## Tasks

- [x] 1.0 Assets and the `Mascot` component
  - [x] 1.1 `/mascot/:path*` gets the one-year `immutable` cache header (req. 1). Update `video-cache.test.ts` to expect exactly the two sources.
    - Done: `next.config.ts` now gives `/video/:path*` and `/mascot/:path*` the same `public, max-age=31536000, immutable` header from one list. `tests/config/video-cache.test.ts` expects exactly those two sources and nothing else cached. Build passes.
  - [x] 1.2 `tests/assets/mascot.test.ts`: the six files exist; the five full poses are 400×520 and the avatar 284×284 (`width`/`height`); each has a `<title>` that matches its alt text in req. 2; none has `<script>`, `<text>`, `font-family`, `@import` or an external `href` (self-contained).
    - Done: `tests/assets/mascot.test.ts` (7 tests), read-only: each of the six files has its `width`/`height` (400×520, avatar 284×284), a `<title>` equal to its alt text in req. 2, and nothing that reaches outside the file (`<script>`, `<text>`, `<foreignObject>`, `font-family`, `@import`, an `href` or `url()` that is not `#local`). A second test feeds the checker a planted bad SVG to prove each rule fires. All six files pass as they are; the only references inside them are local gradients and clip paths.
  - [x] 1.3 `src/components/brand/Mascot.tsx`: the six poses and their alt texts, `size` → height from the ratio, `decorative` → `alt=""`, avatar under 32 px → `LogoMark` (D179), the usage rules in the doc comment. Read the `next/image` guide first (D177). Tests: each pose's alt text and `src`, `decorative`, the height, the small avatar, axe.
    - Done: `src/components/brand/Mascot.tsx`: `MASCOT_POSES` (file, size and pt-BR alt text of each pose), `Mascot({ pose, size, decorative, eager, className })` renders `next/image` with `unoptimized` (the docs recommend it for SVGs), the height from the file's ratio, `alt=""` when decorative, lazy unless `eager` (the docs' replacement for `priority` when only lazy loading must go). The avatar under 32 px renders `LogoMark` instead, labelled "Mascote do Pinbox" unless decorative (D179). The usage rules are in the doc comment. `Mascot.test.tsx` (11): each pose's alt text and `src`, and that the alt text equals the file's own `<title>`; decorative; ratio and default size; lazy/eager; the small avatar; axe. Typecheck, lint and build pass.
  - [x] 1.4 `tests/guards/mascot-placement.test.ts`: no file under `src/app/admin`, `src/components/admin`, or the account deletion and Gmail disconnect components imports `Mascot` or links to `/mascot/` (req. 3).
    - Done: `tests/guards/mascot-placement.test.ts` (2): no source file under `src/app/admin`, `src/components/admin` or `src/app/(app)/configuracoes`, nor `src/components/settings/AccountSection.tsx` (Gmail disconnect and the account), nor any `error.tsx` / `global-error.tsx`, imports `brand/Mascot` or points at `/mascot/`. The root 404 is allowed (D172). Checked by planting an import in `AccountSection.tsx`: the test failed naming that file, then passed once it was removed.

- [x] 2.0 Fonts for the 404 only
  - [x] 2.1 `src/app/not-found-fonts.ts`: Permanent Marker 400, Instrument Serif italic 400, Bricolage Grotesque 800, Shrikhand 400, Caveat 600, Space Mono 700; subset `latin`, `display: "swap"`, the six CSS variables, fallbacks `cursive` / `Georgia, serif` / the Inter stack / `monospace` (req. 10–11). Read the `next/font` guide first. Guard test: only this file loads them, and only `src/app/not-found.tsx` imports it.
    - Done: `src/app/not-found-fonts.ts`: Permanent Marker 400, Instrument Serif italic 400, Bricolage Grotesque 800, Shrikhand 400, Caveat 600, Space Mono 700; subset `latin`, `display: "swap"`, `preload: false` (D173), the six variables (`--font-marker`, `--font-serif-italic`, `--font-grotesque`, `--font-shrikhand`, `--font-hand`, `--font-mono-label`) exported together as `displayFontVariables`, fallbacks `cursive`, `Georgia, serif`, `var(--font-inter), system-ui, sans-serif` and `monospace`. The built CSS reads e.g. `Instrument Serif, Instrument Serif Fallback, Georgia, serif`. `tests/guards/display-fonts.test.ts` (2): no other source file names these fonts, and only `src/app/not-found.tsx` imports the module.
  - [x] 2.2 The check for D173: a bare `not-found.tsx` that uses the six fonts, `pnpm build`, then read the built HTML for `/entrar`, `/privacidade`, `/demo` and a signed-in page, and the CSS each one links. Decide on `preload` and record the result in D173. Write `scripts/check-display-fonts.mjs` (`pnpm check:fonts`) from what the build looks like, and add it to CI after the build.
    - Done: A bare `src/app/not-found.tsx` (title "Página não encontrada", the texts in the six fonts; the real page comes in 3.3) built as a static 404. Read the build: with preloading on, every page's `Link` header preloaded the six files (143 KB); the 404 got none. With `preload: false`, every page preloads Inter only. The six `@font-face` rules still ship in one shared 7 KB stylesheet (1.5 KB gzipped), which downloads nothing by itself. Details in D173. `scripts/check-display-fonts.mjs` (`pnpm check:fonts`, now a CI step after the build): finds the six families' files in the built CSS, then fails if any prerendered page other than the 404 references one, or anything points at `fonts.googleapis.com` / `fonts.gstatic.com`. Passes now (16 files, 14 pages); failed on a planted `preload: true` on Caveat, naming `/admin` and `/admin/usuarios`.

- [x] 3.0 The 404 page
  - [x] 3.1 The proxy change (D171): the app's paths exported from `routes.ts`; the proxy redirects signed-out visitors only for those. Tests: `/quadro` and `/conversa/x` still go to `/entrar`; `/uma-rota-que-nao-existe` goes through; `/admin` unchanged; with a session, everything goes through. Guard test for the `(app)` folders.
    - Done: `APP_PATHS` exported from `src/lib/routes.ts` (the values of `paths`: `/quadro`, `/quadro/ignorados`, `/conversa`, `/contatos`, `/stats`, `/agenda`, `/quadros/novo`, `/quadros`, `/configuracoes`). `src/proxy.ts`: `needsSignIn(pathname)` replaces the public list; a visitor without a session is sent to `/entrar` only from those paths and everything under them; any other address goes through (`/admin` keeps its own rule). Tests: the redirect list grew (`/quadros/b1`, `/stats`, `/agenda`, `/agenda/e1/ics`); unknown addresses, `/quadrox` and `/_nao-encontrado` go through; look-alikes don't need a session; `/administracao` now expects the 404 (still no staff lookup). `tests/guards/protected-paths.test.ts` (2): every folder in `src/app/(app)` is covered, and the list names no folder that doesn't exist; it failed on a planted `src/app/(app)/novapagina`. Live, signed out: `/uma-rota-que-nao-existe` 404, `/quadro` and `/conversa/x` 307 to `/entrar`, `/admin` 404, `/entrar`, `/privacidade`, `/demo` 200. Build passes.
  - [x] 3.2 `PostItDigit` and `HandArrow` (D178), with the fold, shadow and arrow taken from the 404 artboard. Colors from the design tokens (lime, orange, white, black). Tests: `aria-hidden`, the digit, the angle and offset props.
    - Done: `src/components/not-found/PostItDigit.tsx` and `HandArrow.tsx`, drawn from the 404 artboard's own SVGs (`project/NotFound.dc.html`, read as data): the square `M0 0H168V128L128 168H0Z`, the fold `M168 128H128V168Z` in white, `drop-shadow(0 14px 18px rgba(0,0,0,.12))`, the digit as SVG text at 128 in `var(--font-marker)`; the arrow's curve and head. Colors from the tokens (`--color-primary`, `--color-secondary`, `--color-white`, `--color-black`). Both `aria-hidden` and not focusable. D178 updated: the digit is SVG text, as in the design, not HTML on top. `PostItDigit.test.tsx` (3): transform, digit, font, colors, outline, hidden. Typecheck and lint pass; the build runs with 3.3, where they are first used.
  - [x] 3.3 `NotFoundView` and `src/app/not-found.tsx` at the desktop size: header (logo + "Pinbox" → `/`, the Space Mono label), hidden "Erro 404", the three post-its (lime −7° +6 px, orange +4° −10 px, lime −2° +4 px), the three-typeface heading with the lime highlight, the paragraph, the two links with the chevron, the cream panel with the decorative mascot (at most 460 px), the Caveat aside ("post-its…" never wraps) and the arrow; `metadata` (D176). Tests: one `h1` reading "Desculpa, mas não tem nada aqui." (D182), "Erro 404" right before it, the links' `href`s (`/quadro`, `/`), mascot `alt=""`, digits, aside and arrow hidden, axe.
    - Done: `src/components/not-found/NotFoundView.tsx` (copy in `notFoundCopy`) and `src/app/not-found.tsx` (wraps it in `displayFontVariables`; `metadata.title` "Página não encontrada", which the layout makes "Página não encontrada · Pinbox"). Built from the artboard's markup: header (logo + "Pinbox" 24 px bold → `/`; the Space Mono 13 px label, `aria-hidden`, D181), a `sr-only` "Erro 404" right before the `<h1>`, the three post-its (lime −7° +6 px, orange +4° −10 px, lime −2° +4 px), the heading in Instrument Serif italic 76 / Bricolage 800 72 / Shrikhand 76 on the lime highlight (14 px padding, 12 px radius), the paragraph (18 px, 520 px max), "Voltar ao quadro" (black, chevron) → `/quadro` and "Ir para a página inicial" (2 px outline) → `/`, both 56 px tall with a 12 px radius; the cream panel (24 px radius) with the decorative mascot at 460 px loaded eagerly, the Caveat 34 px aside rotated −6° ("post-its…" `whitespace-nowrap`) and the arrow. Tests: `NotFoundView.test.tsx` (5: one heading reading "Desculpa, mas não tem nada aqui.", "Erro 404" before it, the three links and their `href`s, everything decorative hidden, axe with landmarks), `src/app/not-found.test.tsx` (2: title, no second robots tag, renders without a session). Checked live at 1440×900: next to the reference picture it matches; computed sizes as above; all six fonts loaded from the app's own origin. Build: `/_not-found` static; `check:fonts` passes.
  - [x] 3.4 Below the `nav` breakpoint: the panel below the text, mascot at most 280 px, 112 px post-its with an 84 px digit, 48 px heading lines, stacked full-width buttons, 16 px header padding, no sideways scroll at 320 px. Hover lifts 2 px only without reduced motion; focus as D180.
    - Done: Measured live at 1440, 1207, 1024, 800, 799, 375 and 320 px: no sideways scroll at any width. Below `nav` (800 px): the panel under the text, mascot at most 280 px (240 at 320), 48 px heading lines, buttons stacked at full width (288 px at 320), 16 px header padding. Post-its: 112 px, shrinking with the screen below about 400 px (`min(112px, (100vw − 64px) / 3)`, 95 px at 320) because three 112 px squares don't fit in 288 px. Heading lines: `min(48px, (100vw − 32px) / 6.1)`, because "mas não tem" and "nada aqui." need 290 px at 48 px and wrapped at 320 (47.2 px there, one line each). Side by side from a new `wide` breakpoint (`--breakpoint-wide: 75.5rem`, 1208 px: 560 + 520 + gap + padding, the artboard's own wrap point); an arbitrary `min-[1208px]:` lost to `nav:` in the CSS order. The aside and arrow are now placed relative to the mascot with the artboard's offsets (aside −48/−47 px, arrow +62/+27 px), so the arrow finds the head when the panel is under the text (it pointed at empty space at 1024); on phones they sit above the mascot. At 1440 the panel and mascot are back at the design's positions (panel 756 px tall, mascot 83 px down). Hover lift only under `prefers-reduced-motion: no-preference` (checked in the built CSS); keyboard order logo → "Voltar ao quadro" → "Ir para a página inicial", each with the 3 px purple ring (checked computed). Full run: typecheck, lint, prettier, unit + ui 1744, db 401, build (`/_not-found` static), `check:fonts`.

- [ ] 4.0 Checks
  - [ ] 4.1 Live, on the production build: `GET /uma-rota-que-nao-existe` is a 404 with the heading, signed out and signed in; a non-staff `/admin` gives the same page and status (D172); `/conversa/<bad id>` and `/demo/<unknown>` keep their own pages (D168); the title and exactly one `noindex` (D175); the build lists the 404 as static.
  - [ ] 4.2 Accessibility: axe on the server-rendered page after streaming; contrast measured in the browser; keyboard order (logo, the two buttons) and the purple focus; screenshots at 1440×900 and 320 px compared with the reference.
  - [ ] 4.3 Fonts in the browser: on `/entrar`, `/privacidade` and the board, no display font requested; on the 404, all six come from the app's own origin and nothing goes to `fonts.googleapis.com` or `fonts.gstatic.com`. With the fonts blocked, the page still reads well (req. 11).
  - [ ] 4.4 Full run (typecheck, lint, unit + ui, db, guards, build, `check:fonts`), the `design-changes.md` notes, commit.
