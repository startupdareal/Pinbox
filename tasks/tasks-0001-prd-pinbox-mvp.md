# Tasks: Pinbox MVP

Source: [`0001-prd-pinbox-mvp.md`](0001-prd-pinbox-mvp.md) · Approved stack: Next.js (App Router) + TypeScript, Postgres + Prisma, pg-boss, Auth.js v5, Tailwind v4, Vitest.

How we work: one sub-task at a time. After each one: run the tests, check it off here, stop and report. Commit when a parent task is complete.

## Relevant Files

### Project and config

- `package.json`, `pnpm-lock.yaml`: scripts `dev`, `worker`, `test`, `lint`, `typecheck`, `db:migrate`, `db:seed`, `eval`.
- `docker-compose.yml`: local Postgres.
- `.env.example`: placeholder values for every env var. `.env.local` stays out of git.
- `src/env.ts`: validates env vars at startup (Zod) and fails fast.
- `vitest.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`.
- `README.md`: local setup, including the Google Cloud OAuth client in Testing mode.

### Database

- `prisma/schema.prisma`: all tables (see 1.3).
- `prisma/migrations/`: generated migrations.
- `prisma/seed.ts`: fake user, threads and notes for UI work without Gmail.
- `src/server/db.ts`: Prisma client singleton.

### Design system and layout

- `src/styles/globals.css`: Tailwind v4 `@theme` tokens (colors, type, spacing, radius, shadows).
- `src/components/ui/*.tsx`: Button, IconButton, Tag, Chip, Switch, Select, TextField, TextArea, Dialog, Menu, Toast (+ `*.test.tsx`).
- `src/components/sidebar/Sidebar.tsx` (+ test): the shared sidebar.
- `src/app/(app)/layout.tsx`: signed-in layout with the sidebar.
- `src/lib/format.ts` (+ test): pt-BR dates, relative time, currency.
- `src/lib/copy.ts`: all pt-BR UI copy in one place.
- `src/server/log.ts` (+ test): logger that redacts tokens, keys and email bodies.

### Auth and crypto

- `src/server/crypto/encryption.ts` (+ test): AES-256-GCM with key IDs.
- `src/server/crypto/key-provider.ts`: `KeyProvider` interface, env provider (KMS provider later).
- `src/server/auth/config.ts`: Auth.js config (Google provider, scopes, database sessions).
- `src/server/auth/adapter.ts` (+ test): adapter wrapper that encrypts tokens into `google_accounts`.
- `src/server/auth/google-tokens.ts` (+ test): refresh the access token; handle revoked grants.
- `src/server/auth/require-user.ts`: session guard for pages, server actions and routes.
- `src/middleware.ts`: redirect signed-out users to `/entrar`.
- `src/app/entrar/page.tsx`: Login screen.
- `src/app/api/auth/[...nextauth]/route.ts`.
- `public/google-g-logo.svg`: official "G" from Google's branding kit.

### LLM gateway

- `src/server/llm/gateway.ts` (+ test): `generateJson({ prompt, schema })`, retry once on invalid output.
- `src/server/llm/types.ts`, `src/server/llm/errors.ts`: provider config types and error taxonomy.
- `src/server/llm/registry.ts`: provider → adapter map (adding a provider touches only this and its adapter).
- `src/server/llm/adapters/anthropic.ts`, `openai-compatible.ts`, `gemini.ts`, `fake.ts` (+ tests).
- `src/server/llm/url-guard.ts` (+ test): blocks private and loopback hosts unless `LLM_ALLOW_PRIVATE_HOSTS=true`.
- `src/server/llm/connection.ts` (+ test): save, test, mask key, health status.
- `src/server/llm/schemas/thread-analysis.ts`, `daily-summary.ts`, `board-name.ts`, `board-relevance.ts` (+ tests).
- `src/server/llm/prompts.ts` (+ test): loads versioned prompt files.
- `prompts/classify-thread.v1.md`, `daily-summary.v1.md`, `board-name.v1.md`, `board-relevance.v1.md`.

### Gmail and pipeline

- `src/server/gmail/client.ts` (+ test): GET-only client with allowlisted paths, backoff.
- `tests/guards/gmail-readonly.test.ts`: fails if any Gmail write call exists in the code (PRD req. 8).
- `src/server/gmail/parse.ts` (+ test): headers, MIME body, attachment names.
- `src/server/gmail/clean.ts` (+ test): HTML to text, strip quoted replies and signatures, trim to fit.
- `tests/fixtures/gmail-messages.ts`: fake Gmail API messages (Gmail, Outlook, Apple Mail; pt-BR and English).
- `src/server/gmail/first-sync.ts` (+ `tests/db/first-sync.db.test.ts`): first 30-day import.
- `src/server/gmail/save-thread.ts`: saves one thread's metadata (shared by first and ongoing sync).
- `src/server/gmail/history-sync.ts` (+ `tests/db/history-sync.db.test.ts`): ongoing sync from Gmail history (4.5).
- `src/server/jobs/schedules.ts` (+ test): per-user schedules: sync from Settings (4.5, 10.1) and the daily note lifecycle (4.6).
- `src/server/notes/lifecycle.ts` (+ `tests/db/note-lifecycle.db.test.ts`): notes leave the board on their own (4.6).
- `src/server/jobs/handlers.test.ts`: the note lifecycle is queued after each sync.
- `src/lib/sync-status.ts` (+ test), `src/server/queries/sync-status.ts` (+ test), `src/app/api/sync-status/route.ts`, `src/components/sync/SyncStatus.tsx` (+ test): the sync status line and reconnect button (4.7).
- `src/server/pipeline/process-thread.ts` (+ test): classify, summarize, upsert note.
- `src/server/pipeline/category-rules.ts` (+ test): priority order and Settings switches.
- `src/server/pipeline/note-lifecycle.ts` (+ test): auto-removal rules (PRD req. 29).
- `src/server/pipeline/daily-summary.ts` (+ test).
- `src/server/pipeline/board-matching.ts` (+ test).
- `src/server/contacts/extract.ts`, `status.ts` (+ tests).
- `src/server/jobs/queue.ts`, `src/server/jobs/definitions.ts`, `src/server/jobs/schedules.ts`.
- `worker/index.ts`: worker process entry point.
- `tests/fixtures/threads/*.json`: labeled fake threads. `scripts/eval-classification.ts`: `pnpm eval`.

### Screens

- `src/app/(app)/quadro/page.tsx`, `src/app/(app)/quadro/ignorados/page.tsx`
- `src/components/note/Note.tsx`, `NoteMenu.tsx` (+ tests), `src/components/board/*`
- `src/app/(app)/conversa/[id]/page.tsx`
- `src/app/(app)/contatos/page.tsx`
- `src/app/(app)/quadros/novo/page.tsx`, `src/app/(app)/quadros/[id]/page.tsx`
- `src/app/(app)/configuracoes/page.tsx` and its section components.
- `src/server/queries/*.ts` (+ tests): data loaders for each screen.

### Notes

- Unit tests sit next to the code as `*.test.ts(x)`. Cross-cutting tests live in `tests/`.
- `pnpm test` runs the unit tests (no database needed); `pnpm test path/to/file` runs one file.
- `pnpm test:db` runs the database tests in `tests/db/*.db.test.ts` against `pinbox_test` (override with `TEST_DATABASE_URL`). It applies migrations first and empties the tables before each test. Needs `pnpm db:up`.
- The LLM is never called in automated tests: they use the `fake` adapter or mocked HTTP. Only `pnpm eval` calls a real provider, and you run it by hand.

## Decisions (Open Questions and design gaps)

Each one is the simplest reasonable option. Change any of them before we reach the task that uses it.

| #   | Question                                                                                  | Decision                                                                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Data retention, deletion after "Desconectar Gmail" (OQ 1)                                 | Delete all email-derived data **right away** in a background job: threads, message metadata, notes, contacts, custom boards, daily summaries and feedback events. Keep only the user row and Settings. This meets the 30-day limit. While connected, data stays until a note's own lifecycle removes it. |
| D2  | Board before an LLM is connected (OQ 2)                                                   | An empty-state card: "Conecte uma IA para ver seus post-its", how many threads are waiting, and a button to Settings → Conexão com IA. No hosted model.                                                                                                                                                  |
| D3  | Where "Concluído" and "Não é importante" go (OQ 3)                                        | A "⋯" icon button (44 px, `aria-label="Mais ações"`) in the note's top-right corner opens a menu with both items.                                                                                                                                                                                        |
| D4  | First sync window (OQ 4)                                                                  | 30 days, as one constant: `FIRST_SYNC_DAYS`.                                                                                                                                                                                                                                                             |
| D5  | Rename and delete custom boards (OQ 5)                                                    | A "⋯" menu in the board header: "Renomear" (dialog with a text field) and "Excluir quadro" (confirmation dialog).                                                                                                                                                                                        |
| D6  | Relevance threshold (OQ 6)                                                                | 0.6, as one constant: `BOARD_MATCH_THRESHOLD`.                                                                                                                                                                                                                                                           |
| D7  | Skipped list (OQ 7)                                                                       | Its own page, `/quadro/ignorados`: a list of subject, sender, reason and date, reason filter chips, and "Deveria estar no quadro" on each row.                                                                                                                                                           |
| D8  | LLM error state (OQ 8)                                                                    | An "Erro" chip with the `error` fill (#FF2222) and **black** text (white fails contrast). Below it, a plain pt-BR sentence for the reason: wrong key, model not found, server unreachable or rate limited.                                                                                               |
| D9  | Needs action tag: the design shows "Formulário" and "Download", the PRD says the category | The LLM returns an optional `action_kind` (`form`, `download`, `sign`, `pay`, `book`, `other`). The tag shows its pt-BR label ("Formulário", "Download", "Assinar", "Pagar", "Agendar"); for `other` or nothing, "Precisa de ação". The filter and colors still use the category.                        |
| D10 | Which threads to import                                                                   | Gmail query `newer_than:30d -in:spam -in:trash -in:chats`. Threads where every message is from the user are stored but not sent to the LLM; this saves cost.                                                                                                                                             |
| D11 | "User replied" detection (PRD req. 29)                                                    | A message in the thread has the `SENT` label, or its `From` is the user's address, and it is newer than the last message from someone else.                                                                                                                                                              |
| D12 | Expired `historyId` (Gmail returns 404)                                                   | Re-run the 30-day import. It is idempotent, so nothing is duplicated.                                                                                                                                                                                                                                    |
| D13 | Turning a category off in Settings                                                        | Applies to existing notes too: they move to Skipped with reason "Other", and come back if the switch is turned on again. No LLM call.                                                                                                                                                                    |
| D14 | Note tilt setting (Design §6)                                                             | A switch "Inclinar post-its" in a small "Aparência" group at the end of Settings. Always off under `prefers-reduced-motion`. Each note's angle comes from its thread ID, so it doesn't jump between renders.                                                                                             |
| D15 | First daily summary                                                                       | Covers everything since the first sync finished. If nothing arrived, it says so in one sentence and makes no LLM call.                                                                                                                                                                                   |
| D16 | Company for contacts                                                                      | From the email domain, except free-mail domains (gmail.com, outlook.com, hotmail.com, yahoo.com, icloud.com, uol.com.br, bol.com.br…), which show nothing unless the LLM named a company.                                                                                                                |
| D17 | KMS (PRD §7)                                                                              | Local dev uses `ENCRYPTION_KEY` through the `KeyProvider` interface. A KMS provider is a pre-production task, outside this list.                                                                                                                                                                         |
| D18 | Board updates during first sync                                                           | While a sync is running, the board polls for new notes every 5 seconds. No websockets in the MVP.                                                                                                                                                                                                        |
| D19 | Token budget for one thread (PRD req. 12) | 12,000 tokens per thread (`THREAD_TOKEN_BUDGET`) and 4,000 per message (`MESSAGE_TOKEN_CAP`), counted as characters ÷ 3 (no tokenizer per provider). Small enough for any model the user connects and cheap per call. |
| D20 | A thread deleted in Gmail, or moved entirely to Trash/Spam (PRD doesn't say) | Removed from Pinbox with its messages and note on the next sync. Drafts and chat messages never count as messages of a thread. |
| D21 | Good to know "older than 7 days" (PRD req. 29) | Counted from the thread's last message (`Note.sortAt`), so first-sync news older than a week doesn't reach the board. Notes the user moved back with "Deveria estar no quadro" don't age out; they leave with "Concluído". Expired notes come back only through re-analysis when a new message arrives (5.3). |

## Tasks

- [x] 1.0 Project setup, database schema, design tokens and the shared sidebar layout
  - [x] 1.1 Create the Next.js + TypeScript app with pnpm, ESLint, Prettier and Vitest. Add the `test`, `lint` and `typecheck` scripts and a `.gitignore` that excludes `.env*.local`. One smoke test passes.
    - Done: Next.js 16.5 (App Router, `src/`), Node 24+, pnpm 12. The `.gitignore` ignores every `.env*` file except `.env.example`. Prettier skips `tasks/` and `KICKOFF-claude-code.md`. `typecheck` runs `next typegen` first, so route types such as `LayoutProps` exist.
  - [x] 1.2 Add `docker-compose.yml` (Postgres 17), Prisma, `.env.example` and `src/env.ts`, which validates every env var and fails fast with a clear message.
    - Done: Prisma 7.10 (config in `prisma.config.ts`, client generated to `src/generated/prisma`, `@prisma/adapter-pg` driver). `src/instrumentation.ts` validates env when the server starts. A test keeps `.env.example` in sync with `src/env.ts`. Compose also creates `pinbox_test` for integration tests.
    - Verified with Docker: Postgres 17 starts healthy on `127.0.0.1:5432` with `pinbox` and `pinbox_test`; `.env.local` (generated, Google values are `REPLACE-ME` placeholders) passes `src/env.ts`.
  - [x] 1.3 Write the Prisma schema and first migration: `User`, `Session`, `Account` (Auth.js, no token columns used), `GoogleAccount` (encrypted tokens, `historyId`, sync state), `LlmConnection` (encrypted key, last 4 chars, status), `Settings`, `Thread`, `MessageMeta` (headers, dates, `isFromUser`, attachment names, **no bodies**), `Note` (category, `actionKind`, LLM output JSON, status, prompt version), `Contact`, `ThreadContact`, `CustomBoard`, `CustomBoardPin`, `FeedbackEvent`, `DailySummary`. Unique keys for idempotency (`userId + gmailThreadId`).
    - Done: 14 tables, snake_case in Postgres, UUID v7 IDs, everything cascades from `users`. Migration `prisma/migrations/20261209120000_init` was generated from the schema without a database (`prisma migrate diff`). `tests/guards/schema.test.ts` fails if a column could hold an email body or a token/key column isn't `*Enc`.
    - Changed from the plan: no separate Auth.js `Account` table. `GoogleAccount` doubles as the Auth.js account row (Google `sub` = providerAccountId), so tokens exist in one place only, encrypted. Our adapter in 2.2 maps to it. No `VerificationToken` table: there is no email sign-in.
    - Also decided: `Note` keeps both `llmCategory` (what the LLM said) and `category` (what the board shows), so D13 can move notes to Skipped and back without an LLM call. `Note.override` records "Não é importante" / "Deveria estar no quadro", so later LLM runs don't undo the user's correction.
    - Verified with Docker: `pnpm db:migrate` applied the offline-generated migration with no drift ("in sync with your schema"); the 6 schema tests in `tests/db/schema.db.test.ts` pass.
  - [x] 1.4 Add the design tokens to `globals.css` with Tailwind v4 `@theme`: colors, type scale, 8-point spacing, radius, shadows. Load Inter with `next/font`. Headings use `Graphik, Inter`. Add visible focus styles.
    - Done: Tailwind's default colors, radii and shadows are switched off, so only design-system values exist. Classes: colors `bg-primary`, `bg-note-reply|action|deadline|fyi`, `text-gray-800`…; type `text-heading-h4`, `text-content-m`, `text-body-s`, `text-button-m` (size, line height and weight in one); `rounded-m`, `shadow-card`; breakpoint `nav:` (800 px). Spacing keeps Tailwind's 4 px step (even numbers = 8-point grid). Focus: 2 px black ring, white on `surface-dark`. Reduced motion turns off transitions.
    - `design/tokens.json` is a copy of the design system's tokens; `tests/guards/design-tokens.test.ts` keeps the CSS in step with it. `src/lib/contrast.ts` checks every text pair the screens use (≥ 4.5:1) and the focus ring (≥ 3:1).
  - [x] 1.5 Build the UI primitives: Button (black, ghost, lime, CTA purple), IconButton (44 px, requires `aria-label`), Tag, Chip, Switch (`role="switch"`, `aria-checked`), Select, TextField, TextArea, Dialog, Menu, Toast. Tests check the accessibility attributes.
    - Done, in `src/components/ui/` (+ `src/components/icons.tsx`). No UI library: native elements where they exist (`<select>`, `<dialog>` with `showModal()`), and the WAI-ARIA menu button pattern for Menu. Button defaults to `type="button"`. IconButton requires a `label`. Field wires label, hint and error (`aria-describedby`, `aria-invalid`). Toast is a live `role="status"` region that pauses on hover/focus; with an action it stays 8 s.
    - Tests: `pnpm test` now runs a `ui` project (jsdom + Testing Library) next to `unit`. Every component also runs through axe-core (`tests/axe.ts`). 46 component tests.
    - Not visually checked in a browser yet: the first screen that uses them is 1.7.
  - [x] 1.6 Write `src/lib/format.ts`: "Quarta-feira, 9 de dezembro", DD/MM, "há 2 h", "Ontem", "Há 2 dias", R$ 2.450. Write `src/lib/copy.ts` with the shared copy. Tests for every format.
    - Done. Every function that shows a moment takes the user's time zone (and `now` for relative times), because pages render on the server. Due dates (Postgres DATE) use `formatDueDate`, which never shifts the day.
    - Relative-time rule for notes (my reading of the design): under 1 min "agora", under 1 h "há N min", under 6 h "há N h", later the same day "Hoje", the day before "Ontem", 2–6 days "Há N dias", older "DD/MM" (+ year if different). `formatAgoInline` gives the lowercase form for sentences ("Sincronizado há 2 min", "ontem às 18:05").
    - `copy.ts` labels database enums with `Record<Enum, string>`, so a new enum value without a pt-BR label fails the type check. Zero counts take the plural ("0 notas").
  - [x] 1.7 Build the shared sidebar and signed-in layout: logo + gear, Quadro and Contatos, "Meus quadros" with the + button, connected inbox with "Somente leitura". The active item gets the 4 px orange bar and bold text. It stacks above the content below 800 px. Placeholder pages for every route.
    - Done. `SidebarView` is pure markup that takes the path; `Sidebar` reads it with `usePathname()` inside `<Suspense>`, because Cache Components can't know the path of `/conversa/[id]` and `/quadros/[id]` at build time (the fallback shows the same sidebar with nothing marked). Conversation and skipped pages keep "Quadro" active; Settings turns the gear lime; `/quadros/novo` shows a "Novo quadro" item, as in the design. Paths live in `src/lib/routes.ts`. Skip link "Pular para o conteúdo". Each page has its own title ("Contatos · Pinbox"). `/` redirects to `/quadro`.
    - Checked in the browser at 1280 px and 375 px. Until 2.5, the sidebar shows the design's sample inbox and no boards.
    - Also fixed in Dialog and Menu (1.5): Next 16 keeps a page mounted but hidden after navigating away, so both now close when hidden.
    - `.claude/launch.json` ("pinbox-ui-preview") runs `pnpm dev` on port 3100 with fake env values, for UI checks before `.env.local` exists. Don't use it for real sign-in: its values override `.env.local`.
  - [x] 1.8 Write `src/server/log.ts` with redaction of tokens, keys, `Authorization` headers and body fields. Test that they never reach the output.
    - Done, no logging library. One JSON line per entry; `log.child({ job, userId })` adds context. Every entry is cleaned, message and bindings included: secret-named fields and email-content fields (`body`, `html`, `snippet`, `prompt`, `messages`, `parts`…) → `[REDACTED]`; secret-shaped values anywhere (Bearer, `ya29.`, `1//`, `sk-…`, `AIza…`, `GOCSPX-`, JWTs, `?access_token=`, URL passwords) → `[REDACTED]`; email addresses masked (`a***@empresa.com`); strings over 1,000 characters dropped; errors keep only name, message, stack, code, status and cause.
    - ESLint forbids `console.*` in `src/server/`, `src/app/api/` and `worker/`, so server code can't bypass the logger.
    - The final test logs an object full of fake secrets and an email body and checks none of them appear in the output.
  - [x] 1.9 Write `prisma/seed.ts`: a fake user with threads and notes in every category, so the screens can be built before Gmail and the LLM are wired up.
    - Done. `prisma/seed-data.ts` builds the data (pure, dates relative to now); `prisma/seed.ts` writes it in one transaction with `pnpm db:seed`. User `voce@suaempresa.com.br` (the design's sample): the design's 8 notes, a gray "Não foi possível resumir" note, a "Concluído" note, a pending and a not-needed thread, 12 skipped threads (newsletters, notifications, receipts, promotion), contacts including one "Sem contato", the "Mudança de janeiro" custom board, today's daily summary, an Ollama LLM connection and a Google account **with no tokens or keys**. All addresses use `.example` domains or the design's sample domain.
    - Safe to rerun: it replaces only that user's data. It refuses `NODE_ENV=production` and any database host other than localhost.
    - Tests: 12 unit tests on the data (PRD length limits, categories, one timeline line per message…). 6 database tests in `tests/db/seed.db.test.ts`.
    - Verified with Docker: `pnpm db:seed` writes 24 threads, 9 notes on the board, 12 skipped, 19 contacts and 1 custom board, and running it twice changes nothing; the 6 seed tests pass.

- [x] 2.0 Google sign-in (OAuth with `gmail.readonly`) and encrypted token storage
  - [x] 2.1 Encryption module: AES-256-GCM, a fresh IV per value, stored as `keyId:iv:tag:ciphertext`. `KeyProvider` interface plus the env provider. Tests: round trip, tampering fails, unknown key ID fails.
    - Done: `secrets().encrypt(plaintext, context)` / `decrypt(stored, context)`. Added beyond the plan: every call takes a **context** (e.g. `google_accounts.refresh_token:${userId}`), bound in as GCM associated data, so a value copied to another user's row or another column fails to decrypt. Failures are `DecryptionError` with `MALFORMED`, `UNKNOWN_KEY` or `AUTH_FAILED`, never the value itself.
    - `KeyProvider` is async (a KMS call will be). `createStaticKeyProvider` supports several keys for rotation; `needsReencryption()` finds values on an old key. A test decrypts our output with plain `node:crypto`, so the format is standard AES-256-GCM.
  - [x] 2.2 Auth.js config: Google provider with exactly `openid email profile https://www.googleapis.com/auth/gmail.readonly`, `access_type=offline`, `prompt=consent`, database sessions. The adapter wrapper encrypts the refresh and access tokens into `GoogleAccount` and stores none in `Account`. Tests check that no plain token is ever written.
    - Done with next-auth 5.0.0-beta.32. A custom adapter (`src/server/auth/adapter.ts`) rather than a wrapper, since there is no `Account` table (see 1.3). Tokens are encrypted per user and column; the `id_token` isn't stored. Auth.js only saves tokens on the first sign-in, so the `signIn` event saves them on every sign-in (Google sends a new refresh token each time with `prompt=consent`).
    - Added beyond the plan: session tokens are stored as SHA-256 hashes (a leaked `sessions` table can't be replayed as logins); the Google provider checks `state` as well as PKCE (login-CSRF protection); Auth.js's own logs go through the redacting logger; the session sent to the browser holds only id, email, name and image.
    - Checked against the running app: the sign-in redirect goes to Google with exactly the four scopes, `access_type=offline`, `prompt=consent`, PKCE and `state`; a sign-in without the CSRF token is refused.
    - Fixed along the way: `/` now redirects in `next.config.ts` (the 1.7 page-level redirect logged an error under Cache Components); long stack traces in logs are cut short instead of dropped (1.8).
    - For later: production must set `AUTH_URL` (= `APP_URL`), or Auth.js won't trust the host (10.8 README). "Desconectar Gmail" (10.2) should keep the `google_accounts` row with status `DISCONNECTED` and no tokens: deleting it would make a later sign-in fail with Auth.js's `OAuthAccountNotLinked`.
    - Verified with Docker: the 4 tests in `tests/db/auth-adapter.db.test.ts` pass, including a raw-SQL dump of `google_accounts` with no plain token and `sessions` holding only hashes.
    - Verified with a real Google sign-in (your OAuth client, Testing mode): the user, settings and Google account were created with `gmail.readonly` granted; both tokens stored only as `k1:` ciphertext (no plain token in the row); the session stored as a SHA-256 hash; the stored access token decrypts and a forced refresh at Google returned a new one; exactly one first-sync job was queued and the worker completed it.
    - Fixed after that sign-in: Next's dev request log printed the OAuth callback URL with Google's one-time `code` and `state`. `next.config.ts` now leaves `/api/auth/*` out of that log (dev only; production doesn't log requests).
    - Google Cloud setup that was needed: redirect URI `http://localhost:3000/api/auth/callback/google` (the full path), Testing mode with a test user, the four scopes under Data Access, and the Gmail API enabled (for task 4). `.claude/launch.json` has a `pinbox-dev` config that runs on port 3000 with `.env.local`.
  - [x] 2.3 Login page "Entrar com Google" from the design: what Pinbox can do and what it never does, and the dark Google button with the official "G" logo.
    - Done: `src/components/auth/LoginView.tsx` (markup, testable without Auth.js), `GoogleSignInButton.tsx` (the design's black button with the full-color "G" on a white tile, inline SVG instead of `public/google-g-logo.svg`), `PendingGoogleButton.tsx` ("Abrindo o Google…" while submitting), and a server action in `src/app/entrar/actions.ts` that calls Auth.js `signIn("google")`.
    - Checked in the browser at 1440 px and 375 px (no sideways scroll), and clicking the button reaches Google's sign-in page.
    - **Open: Google branding.** The button follows the design (black fill, Inter, "Entrar com Google"). Before restricted-scope verification, compare it with Google's current sign-in branding guidelines: they may require their standard dark button (#131314 fill, Roboto, their pt-BR wording such as "Fazer login com o Google"). Only `GoogleSignInButton.tsx` would change.
  - [x] 2.4 Declined permission: when Google returns `access_denied`, or the granted scopes lack `gmail.readonly`, show the explanation and a "Tentar de novo" button. Test both cases.
    - Done. "Cancelar" on Google's screen reaches `/entrar?error=OAuthCallbackError` (Auth.js drops Google's `access_denied` from the URL). An unticked Gmail permission is caught by the Auth.js `signIn` callback, which redirects to `/entrar?error=GmailNotGranted` before any user or token is saved. Both show "O Pinbox precisa ler seu Gmail para funcionar" (`role="alert"`) and a "Tentar de novo" button; any other code shows "Não foi possível entrar".
    - `src/lib/login-errors.ts` maps known codes to fixed copy: text from the URL is never shown. Only the sign-in card reads the URL, inside `<Suspense>`; the rest of `/entrar` stays a static shell.
    - Checked in the browser and with direct requests, including a crafted `?error=` value (not shown on the page).
  - [x] 2.5 Session protection: middleware for every signed-in route and `requireUser()` for server actions and route handlers. Test that the session sent to the browser holds no token fields.
    - Done, following the Next 16 auth guide. `src/proxy.ts` (Next 16's name for middleware) only checks that a session cookie exists, with no database call, and sends anyone without one to `/entrar`. The real check is `requireUser()` / `getCurrentUser()` in `src/server/auth/session.ts` (validated against `sessions`, cached per request); **every page loader, server action and route handler that touches user data must call it** (route handlers answer `unauthorized()` → 401). Layouts aren't a security boundary.
    - The sidebar now loads the user's Gmail address and custom boards (`src/server/queries/sidebar.ts`) inside `<Suspense>`, with a neutral loading state instead of the sample address. Signed-in users opening `/entrar` go to `/quadro` (validated session, so a stale cookie can't loop). `Session.user` is typed (`src/types/next-auth.d.ts`).
    - Fixed: Auth.js uses random values while reading a session, which Cache Components refuses in a prerendered shell; `getCurrentUser()` calls `io()` first.
    - Checked on the running server: every signed-in route redirects without a cookie; with a forged cookie and no database, Auth.js treats the visitor as signed out and the page redirects to `/entrar` (streamed redirect plus meta refresh).
    - **Consequence:** the app screens now need a real session. Until Docker and the Google OAuth client are set up, only `/entrar` can be viewed in the browser.
  - [x] 2.6 Access-token refresh helper: refresh through Google's token endpoint, re-encrypt and save. On `invalid_grant`, mark the account "needs reconnect". Tests with mocked HTTP.
    - Done: `getGoogleAccessToken(userId)` in `src/server/auth/google-tokens.ts`. Returns the stored token while it has more than 2 minutes left; otherwise refreshes (10 s timeout) and saves the new token encrypted, plus a rotated refresh token if Google sends one. Parallel callers share one refresh.
    - `GoogleReconnectRequired` (sync must stop for this user): no account, `DISCONNECTED`, already `NEEDS_RECONNECT`, `invalid_grant`, no refresh token, an unreadable refresh token, or a refresh whose scopes no longer include `gmail.readonly`. In the last five cases the account becomes `NEEDS_RECONNECT` and its tokens are cleared; signing in again reactivates it (2.2).
    - `GoogleTokenError` with `retryable`: true for 429, 5xx and network failures; false for other errors such as `invalid_client` (our configuration), which never flag the user's account.
  - [x] 2.7 Set up the pg-boss queue and `worker/index.ts`. After first sign-in, enqueue the first-sync job (a stub until 4.4).
    - Done with pg-boss 12.41 (its own `pgboss` schema in the app database). `src/server/jobs/definitions.ts` lists every job (queue name, Zod payload of ids only, policy, retry defaults); `queue.ts` starts pg-boss, creates the queues and validates payloads in `enqueue()`; `worker.ts` + `handlers.ts` run them. `pnpm worker` / `pnpm worker:dev` start the process, which stops gracefully on SIGINT/SIGTERM.
    - `gmail-first-sync` uses the "exclusive" policy keyed by user: one queued-or-running import per user, so repeated sign-ins are safe. Retries: 5, with exponential backoff from 30 s.
    - The Auth.js `signIn` event queues it whenever the Google account has no `firstSyncCompletedAt` (new users, and anyone whose first import never finished). If the queue is unreachable, sign-in still succeeds and the error is logged.
    - Verified with Docker: the 2 tests in `tests/db/queue.db.test.ts` pass; `pnpm worker` starts, creates `gmail-first-sync` with the exclusive policy, and ran a first-sync job queued for the seed user (a duplicate was refused). Graceful stop on SIGTERM isn't verified: on Windows the test harness kills the process without a signal.

- [x] 3.0 LLM gateway and the Settings → Conexão com IA screen
  - [x] 3.1 Gateway interface, types and error taxonomy (`auth`, `model_not_found`, `unreachable`, `rate_limited`, `invalid_output`, `unknown`). `generateJson` validates with Zod and retries once on invalid output. Provider registry and the `fake` adapter. Tests.
    - Done in `src/server/llm/`: `generateJson({ connection, schema, schemaName, system, prompt, maxOutputTokens })` turns the Zod schema into JSON Schema for the adapter, strips a stray ```json fence, validates with Zod, and on a bad answer retries once with a note naming the problem fields (never echoing the answer). Two bad answers → `LlmError("INVALID_OUTPUT")`. Temperature defaults to 0; 60 s timeout, combinable with a caller's `AbortSignal` (timeout → `UNREACHABLE`).
    - `LlmError` kinds match the `LlmErrorKind` enum; `retryable` (rate limited, unreachable) is for the job queue, `breaksConnection` (auth, model not found) for 3.8. Provider errors are not retried by the gateway: the queue retries with backoff.
    - Logs: provider, model, schema, attempt, validity, duration and token counts; never prompts, answers or keys (tested). `registry.ts` is empty until the adapters arrive in 3.2–3.4.
    - Work for 3.0 is on the local branch `feat/llm-gateway` (from PR #1's branch), not yet committed.
  - [x] 3.2 Anthropic adapter (structured JSON output). Tests with mocked HTTP: success, wrong key, unknown model, 429.
    - Done: `src/server/llm/adapters/anthropic.ts`, on the official `@anthropic-ai/sdk` (1.18), registered for `ANTHROPIC`. One Messages API call with `output_config.format` set to the gateway's JSON Schema; no `temperature` (current Claude models reject sampling parameters); `max_tokens` = the answer's budget + 4,096 for thinking, which is on by default on current models; SDK retries off (the queue retries). Default model when none is set: `claude-opus-5-5`.
    - Errors: 401/403 → AUTH, 404 → MODEL_NOT_FOUND, 429 and 529 (overloaded) → RATE_LIMITED with `retry-after`, 5xx/network/timeout/abort → UNREACHABLE, a `refusal` stop → UNKNOWN (not retried). The provider's error text is never copied, since it can echo the prompt. A truncated answer (`max_tokens`) is left to the gateway's validation and single retry.
    - Tests run the real SDK against a fake `fetch`: request shape, every error kind, retry-after, abort, refusal, and a retry through `generateJson`. Note: SDK 1.x sends the key as `Authorization: Bearer`, not `x-api-key`. Not yet tried against the real API (needs a key; 3.6's "Testar conexão" will do it).
  - [x] 3.3 OpenAI-compatible adapter, covering OpenAI, Azure OpenAI (address + deployment), Ollama and custom URLs. Uses JSON-schema output where the server supports it, JSON mode otherwise. Tests with mocked HTTP.
    - Done: `src/server/llm/adapters/openai-compatible.ts`, plain `fetch` to Chat Completions, registered for `OPENAI`, `AZURE_OPENAI`, `OLLAMA` and `OPENAI_COMPATIBLE`. Endpoints: OpenAI `https://api.openai.com/v1`; Azure `{address}/openai/deployments/{deployment}/chat/completions?api-version=2024-10-21` with the `api-key` header and no model; Ollama `{address or http://localhost:11434}` + `/v1` (added if missing), key optional; custom servers `{API root}/chat/completions`.
    - `response_format: json_schema` with `strict: false` (strict mode rejects some keywords; the gateway validates anyway). OpenAI and Azure get `max_completion_tokens` and no temperature (their reasoning models reject both old forms); self-hosted servers get `max_tokens` and `temperature`. If Ollama or a custom server rejects `json_schema` (400/422 naming `response_format`), one more request in JSON mode with the schema in the system prompt.
    - Errors: 401/403 AUTH, 429 RATE_LIMITED (+ retry-after), 5xx and network/abort UNREACHABLE, a 404 is MODEL_NOT_FOUND only if it mentions the model (Azure: the deployment), otherwise UNREACHABLE (wrong address). Refusals and content-filter stops → UNKNOWN. Bad addresses (missing, not http(s), with user:password) fail before any request; redirects are refused. The URL guard for private hosts arrives in 3.5.
    - Not yet tried against real servers (3.6's "Testar conexão").
  - [x] 3.4 Gemini adapter. Tests with mocked HTTP.
    - Done: `src/server/llm/adapters/gemini.ts`, plain `fetch` to the Gemini API's `v1beta/models/{model}:generateContent`, registered for `GEMINI`. The key goes in the `x-goog-api-key` header (never the URL, so it can't reach request logs). Output: `responseMimeType: application/json` + `responseJsonSchema`; `maxOutputTokens` = the answer's budget + 4,096 for thinking; no temperature (Google recommends the default for current models). Thought parts are skipped. A model may be written `models/…`. No default model: the user picks one.
    - Errors: 400 `API_KEY_INVALID` and 403 → AUTH, 404 → MODEL_NOT_FOUND, 429 → RATE_LIMITED (+ retry-after), 5xx/network/abort → UNREACHABLE, other 400s → UNKNOWN. A blocked prompt or a SAFETY/RECITATION/… stop → UNKNOWN (not retried). Truncated output (MAX_TOKENS) is left to the gateway's retry. Google's error text is never copied.
    - A test checks every `LlmProvider` enum value now has an adapter. Not yet tried against the real API (3.6's "Testar conexão").
  - [x] 3.5 URL guard for user-supplied addresses: block private, loopback and link-local hosts unless `LLM_ALLOW_PRIVATE_HOSTS=true`. Resolve DNS before checking. Tests.
    - Done: `src/server/llm/url-guard.ts`. Blocks IPv4 private, loopback, link-local (incl. 169.254.169.254), CGNAT, multicast, reserved and documentation ranges; IPv6 loopback, unspecified, unique-local, link-local, multicast and documentation; and IPv4 hidden inside IPv4-mapped (`::ffff:…`) or NAT64 addresses. Every DNS answer must be public, not just the first.
    - Checked twice: `assertAllowedUrl()` before the request (also for the 3.6 form), and again at connect time through an undici `Agent` whose DNS lookup refuses non-public answers, so DNS rebinding (public at check time, private a moment later) is still blocked. Added `undici` 8 (same major as Node's own fetch).
    - Applies to Azure OpenAI, Ollama and custom servers (OpenAI, Anthropic and Gemini have fixed public addresses). A blocked address is an `UNREACHABLE` error that says "not allowed (PRIVATE_ADDRESS)" in logs; 3.6 shows the specific pt-BR reason.
    - Tests include a real local HTTP server: blocked by default with zero requests reaching it, reachable with `LLM_ALLOW_PRIVATE_HOSTS=true`, and the connect-time check refusing `localhost` on its own. `.env.example` keeps `LLM_ALLOW_PRIVATE_HOSTS=true` for local Ollama; production must leave it false.
  - [x] 3.6 Connection service: test connection, save only if the test passes, encrypt the key, return only the last 4 chars, replace the key. Map errors to plain pt-BR reasons (D8). Tests.
    - Done: `src/server/llm/connection.ts`, taking a `userId` (the 3.7 server actions call `requireUser()` first). `testConnection()` validates the form (Zod, bounded lengths), checks user-typed addresses with the URL guard, then makes one tiny structured call through the real gateway (`{"ok": true}`, 50 output tokens, 30 s). `saveConnection()` runs the same test and saves only on success: key encrypted with context `llm_connections.api_key:{userId}`, last 4 chars in clear, status CONNECTED. Only the fields the provider uses are stored.
    - An empty key field keeps the stored key, but only for the same provider; changing provider asks for a new key. A keyless Ollama connection clears any old key. An undecryptable stored key is treated as missing (asks again).
    - Results: `{ ok: true, model }`, field errors (pt-BR, per provider: model, address, deployment, key), or `{ kind, message }` with the D8 sentence from `llmErrorMessage`; refused addresses get the specific sentence from the new `llmAddressMessage`.
    - Also: `getConnectionView()` for Settings (never the key; includes the pt-BR reason when in Erro) and `loadConnectionConfig()` for the worker (decrypted, only while CONNECTED).
    - Tests: 25 unit (fake adapter through the real gateway) and 1 Postgres test (raw SQL shows no plain key).
  - [x] 3.7 The Conexão com IA section in Settings: provider select with the right fields per provider, status chip, "Testar conexão", "Salvar conexão", the features list with "Ativo" or "Aguardando conexão", and the privacy notice.
    - Done: `src/components/settings/LlmConnectionSection.tsx` (client), loaded by `src/app/(app)/configuracoes/page.tsx` inside `<Suspense>`; server actions in `configuracoes/actions.ts` call `requireUser()` first and `refresh()` after a save. The rest of Settings (account, what becomes a note, sync, language) stays for 10.1; the page shows only its header and this section for now.
    - Fields per provider: Anthropic/OpenAI/Gemini → model + key; Azure → address + deployment ("Implantação") + key; Ollama and custom → model + address + optional key. A saved key shows as `••••••••a1b2 (deixe em branco para manter)` and only for the same provider; the key field is cleared after a save. Chip: Não configurado (black), Testando… (cream), Conectado (lime), Erro (red, black text, with the saved reason — D8). Features "Ativo" only while connected. Testing never changes the saved status.
    - Checked in the running app with a temporary session for the seed user (deleted afterwards): the saved Ollama connection renders; "Testar conexão" against the stopped Ollama shows the plain "Não foi possível falar com o servidor…"; empty fields get per-field errors; a fake Anthropic key sent to the **real** Anthropic API came back 401 and showed "A chave de API não foi aceita… A conexão não foi salva.", the database kept the old connection, and the key never reached the logs. 375 px: no sideways scroll.
  - [x] 3.8 Connection health: when a job fails with `auth` or `model_not_found`, set the connection to "Erro" and record the reason (the board banner is in 6.5). Test.
    - Done: `generateForUser(userId, input)` in `src/server/llm/user-llm.ts` is the one way jobs call the LLM. It loads and decrypts the saved connection, calls the gateway, and on AUTH or MODEL_NOT_FOUND sets the connection to ERROR with `lastError` and `lastCheckedAt`. Rate limits, outages and invalid answers leave it CONNECTED (the queue retries). An unreadable stored key counts as AUTH.
    - Without a working connection (none, or in Erro) it throws `LlmNotConnectedError` and calls nothing: jobs should skip LLM work rather than fail and retry. Saving a working connection again (3.6) sets it back to CONNECTED.
    - Race-safe: the update matches the `updatedAt` of the version the call used, so a connection the user re-saved during a failing call stays CONNECTED.
    - Tests: 12 on Postgres, including that race. The fake adapter now also accepts async scripted replies.

- [x] 4.0 Gmail sync: first 30-day import and ongoing history sync, with a read-only guard test
  - [x] 4.1 **Read-only guard test first** (`tests/guards/gmail-readonly.test.ts`). It scans `src/` and `worker/` and fails on Gmail write paths or methods (`/send`, `/modify`, `/batchModify`, `/trash`, `/untrash`, `/delete`, `/batchDelete`, `/import`, `/insert`, `/labels`, `/drafts`, `/settings`) and on any import of `googleapis` or `@googleapis/gmail`. It also checks that the client refuses any method other than GET and any path outside the allowlist.
    - Done: the scan parses every `.ts/.tsx/.js` file in `src/` (except `src/generated`) and `worker/` with the TypeScript parser and reads string and template literals, so comments don't trip it. It fails on:
      - a write path segment in a string;
      - a client-library write call on `users.messages`, `users.settings.filters` and the like;
      - an import, `require` or dynamic import of `googleapis` or `@googleapis/*`, or either one in `package.json`;
      - any Gmail OAuth scope other than `gmail.readonly` (including `mail.google.com`);
      - the Gmail API address anywhere except `src/server/gmail/guard.ts`.
    - Test files may name write paths (to prove they are refused) but may not import the libraries. The scanner tests itself on 17 bad and 7 good samples, among them `client.messages.create()` from the Anthropic SDK, which must not count.
    - Decision: the runtime check lives in `src/server/gmail/guard.ts` now, so this test can exercise it before the client exists. `assertReadOnlyGmailRequest(method, url)` allows only `GET` to `/profile`, `/threads`, `/threads/{id}`, `/messages`, `/messages/{id}` and `/history` under `https://gmail.googleapis.com/gmail/v1/users/me`. Ids must be hex (Gmail's format), so `/messages/send` can't pass as "get message send". The 4.2 client must call it before every request.
    - Tests: 65, all in the unit project.
  - [x] 4.2 GET-only Gmail client: allowlisted paths (`profile`, `threads` list/get, `messages` list/get, `history` list), exponential backoff on 429 and 5xx, and quota-friendly concurrency. Tests with mocked HTTP.
    - Done: `createGmailClient(userId)` in `src/server/gmail/client.ts`: `getProfile`, `listThreads`, `getThread`, `listMessages`, `getMessage`, `listHistory`. Every URL goes through `assertReadOnlyGmailRequest` (4.1), and the checked URL is the one sent. Requests are `GET` with `redirect: "error"` and a 30 s timeout; the token comes from `getGoogleAccessToken` (2.6) on each attempt. No `raw` format is offered. Answers are checked with Zod (only the fields Pinbox reads); a wrong shape is `INVALID_RESPONSE`.
    - Retries: 429, 5xx, network failures and Gmail's 403 `rateLimitExceeded`/`userRateLimitExceeded`, up to 5 times. Delay 1 s · 2ⁿ plus up to 1 s jitter, capped at 32 s, and never shorter than `Retry-After`. If `Retry-After` asks for more than 32 s the client stops with `RATE_LIMITED` and `retryAfterMs`, so the job queue can retry later instead of holding a worker.
    - Not retried: 401 → `UNAUTHORIZED`, 403 (other reasons) → `FORBIDDEN`, 404 → `NOT_FOUND` (D12 uses this for an expired `historyId`), other 4xx → `BAD_REQUEST`. `GmailApiError.retryable` tells jobs whether to try again later.
    - Decision (quota), revised after the real import (4.4): limiting requests in flight doesn't limit the rate, so every request first takes its quota units from a per-user bucket (`src/server/gmail/quota.ts`, shared by all jobs for that user in the process) refilling at 60 units/s with a 100-unit burst. That's 3,600 a minute, 60% of the project's real limit of 6,000 units per user per minute (`totalQueryCostPerMinutePerUser`; Gmail's docs say 15,000). Costs are measured, not documented: a `threads.get`/`messages.get` is ~120 units in `full` format and ~25 in `metadata` (docs: 10 for both). At most 4 requests are still in flight at once.
    - Rate limits: when Gmail names a retry time (`Retry-After`, "Retry after <time>" in the message, or a per-minute quota in the error details, treated as 60 s) the client waits that long, up to 10 minutes, and pauses every request for that user. A longer wait fails the job for the queue to retry. Google's reason code is kept on the error and in the retry log (`rateLimitExceeded`…).
    - Logs: one `warn` per retry with endpoint, kind, status, attempt and delay. Never the token, URL query (search terms) or response body. Error messages name only the endpoint and status.
    - Tests: 31 with mocked `fetch`, including a race test for the concurrency limiter that failed on its first version (a freed slot could be taken twice).
  - [x] 4.3 Message parsing and cleaning: headers, MIME body (prefer `text/plain`, else HTML to text), strip quoted replies and signatures, attachment names, trim oldest messages first to fit the token budget. Tests with fixture messages in Portuguese and English.
    - Done: `src/server/gmail/parse.ts`: `parseMessage(message, userEmail)` gives addresses (quoted names, `"Lima, Carlos"`, RFC 2047 encoded names), subject, `sentAt` (Gmail's `internalDate`, else the Date header), labels, `isFromUser` (SENT label or From = user, D11), attachment names and the body. Body: the first non-empty `text/plain`, else `text/html`, decoded in the part's charset (ISO-8859-1 tested). It never reads attachments and never walks into them, so an attached `.eml` or `.txt` can't become the body. Inline images (signature logos) are not counted as attachments.
    - `src/server/gmail/clean.ts`: HTML to text with the new `html-to-text` dependency (v10; links' URLs, images, styles, scripts, hidden preview text and signature blocks dropped). Quotes are cut where the reply header starts: Gmail/Outlook/Apple/Yahoo HTML markers, "On … wrote:", "Em … escreveu:" (also wrapped over two lines), "Original Message"/"Mensagem original", Outlook's From/Sent or De/Enviado block, and leftover `>` lines. Forwards are kept: a forward marker stops the cutting, since the forwarded email is the content. Signatures: after `-- `, phone footers ("Enviado do meu iPhone"), and the short lines after a closing ("Atenciosamente,", "Best regards,") near the end; the closing itself stays.
    - Budget (D19): each message is capped at 4,000 tokens; `fitThread(subject, messages)` keeps the newest messages within 12,000 tokens, notes "[N older messages left out]", and cuts the newest message's text if it alone is too long. It also renders the thread text (From/To/Cc/Date/Attachments, the user's messages marked) that 5.3 will send.
    - Tests: 71 with 9 fixture messages in `tests/fixtures/gmail-messages.ts`.
  - [x] 4.4 First-sync job: page through the D10 query, save each thread and its `MessageMeta`, save the `historyId`, and enqueue processing for each thread as soon as it is saved. Record sync status. Tests with mocked Gmail.
    - Done: `runFirstSync(userId)` in `src/server/gmail/first-sync.ts`, now the `gmail-first-sync` handler. It reads the mailbox `historyId` first (so ongoing sync starts from before the listing and misses nothing), pages `threads.list` with `FIRST_SYNC_QUERY` (D4 + D10, 100 per page), fetches each thread with `format: "metadata"` (headers only: From, To, Cc, Subject, Date) and saves it. At the end: `historyId`, `syncState: IDLE`, `firstSyncCompletedAt`, `lastSyncedAt`.
    - `saveThread()` in `src/server/gmail/save-thread.ts` (4.5 reuses it), in one transaction: the Thread row (subject, counts, dates, `lastInboundAt`, `userReplied` per D11, `historyId`) and one `MessageMeta` per message; messages gone from the thread are deleted. Messages in TRASH or SPAM are left out; a thread with nothing else isn't saved. Analysis: only-the-user's threads → `NOT_NEEDED` (D10); a thread whose `analyzedHistoryId` is at least its `historyId` keeps its note's state; anything new or changed → `PENDING` with attempts reset, and is queued.
    - New job `process-thread` (`{ userId, threadId }`, "stately" per thread: at most one queued and one running). Queued right after each thread is saved. Its handler is a stub until 5.3.
    - Errors: the account gets `syncState: ERROR` and a short code in `lastSyncError` (`gmail_unavailable`, `gmail_rate_limited`, `needs_reconnect`, `internal`…), and the job throws so pg-boss retries; the next attempt sets `FIRST_SYNC` again. A Google account that needs reconnecting stops without retrying. A thread deleted between listing and fetching is skipped. No account, a non-active account or a finished first sync: nothing happens.
    - Fix found while wiring: `server-only` throws outside Next.js, and the Gmail modules now run in the worker (plain Node), so it was removed from them. The worker was restarted and starts with both queues.
    - Logs: counts and timing only. Tests: 14 on Postgres with a fake Gmail, including that no body text reaches any table, idempotent re-runs, and that each thread exists when its job is queued.
    - Real run against the developer's Gmail: the token refresh worked, then Gmail answered 403 `accessNotConfigured`, meaning the Gmail API is not enabled in the Cloud project (`plasma-air-440418-k9`). Sign-in doesn't need it; reading mail does. Two fixes came out of it: the client now keeps Google's 403 reason code (only if it looks like a code; never the message text) and the sync records it, e.g. `lastSyncError: gmail_forbidden:accessNotConfigured`; FORBIDDEN and BAD_REQUEST no longer retry (they can't succeed until the setup changes; the next sign-in queues the import again). The log field is `errorCode`, because the logger hides fields named `code`. Setup step for any environment: enable the Gmail API in the project that owns the OAuth client.
    - Attachment names: a metadata fetch has no MIME parts, so the first sync stores none; processing (5.3) fetches the thread in full for the bodies anyway and saves it with `saveThread(…, { hasParts: true })`, which fills them in. A headers-only save (`hasParts: false`) never wipes names already stored.
    - Real runs after enabling the API: the first, at 4 requests in flight and no pacing, used up the per-minute quota in ~15 s and failed. With pacing at the documented costs, 471 threads imported in 9½ min with 30 one-minute waits; measuring showed full gets cost ~120 units. With metadata fetches: 3 min 20 s, 7 waits; metadata gets cost ~24. With both measured costs: **471 threads, 509 messages, 0 waits, 3 min 16 s**; 452 queued for analysis, 19 only-the-user's (NOT_NEEDED), 2 where the user replied last; `syncState: IDLE`, no error; attachment names from the earlier full run kept.
  - [x] 4.5 Ongoing sync: a per-user schedule from the frequency setting (default 1 h) runs `history.list` from the saved `historyId`. Idempotent by `threadId` + last processed `historyId`. D12 fallback. Tests: same event twice creates no duplicate note.
    - Done: `runHistorySync(userId)` in `src/server/gmail/history-sync.ts`, the `gmail-history-sync` job ("exclusive" per user, 2 retries). It pages `history.list` from the account's `historyId` (types messageAdded, messageDeleted, labelAdded, labelRemoved), refetches each changed thread headers-only (~25 units) and saves it with `saveThread`, queuing analysis when Gmail's historyId for the thread moved past the analyzed one. Label changes on threads Pinbox never imported are ignored; a new message imports the thread. The account's `historyId` moves to the newest one Gmail reported only after every thread is saved, so a failure redoes the same work next time (idempotent).
    - D12: if `history.list` answers 404 (historyId too old), the 30-day import (`importRecentThreads`, shared with 4.4) runs again and the historyId restarts from it.
    - D20 (new): a thread Gmail no longer has, or with nothing visible left, is removed. `saveThread` now also hides DRAFT and CHAT messages.
    - Schedules (`src/server/jobs/schedules.ts`): one pg-boss schedule per user (key = userId) in the user's time zone, `missed: "once"`. Each user gets a fixed minute (SHA-256 of the id, 0–59) so syncs spread over the hour: every 15 min, hourly, or twice a day at 06:xx and 17:xx (before the earliest summary times). Created when the first sync finishes; `reconcileSyncSchedules` runs at worker start, adding any missing and removing those of inactive accounts. `scheduleHistorySync`/`unscheduleHistorySync` are ready for the Settings change (10.1). The worker now uses the same pg-boss instance as `enqueue`.
    - Tests: 10 on Postgres with a fake Gmail (new message, new thread, multi-page, ignored labels, trash/delete, drafts, idempotent replay, D12, failure keeps the historyId, skips, logs) and 8 unit tests for the schedules.
    - Real run: the worker scheduled the developer's sync at :08 every hour; a sync queued by hand finished in 0.45 s with no changes since the import. The seed user (fake Google tokens) is also scheduled and will fail with `google_token_unavailable` each hour in dev; harmless.
  - [x] 4.6 Note lifecycle job (PRD req. 29): Needs reply leaves when the user replied (D11), Deadline when the due date passed by more than 1 day, Good to know after 7 days. Runs after each sync and once a day. Tests.
    - Done: `runNoteLifecycle(userId)` in `src/server/notes/lifecycle.ts`, the `note-lifecycle` job ("stately" per user). Three `updateMany`s on OPEN notes set `status: EXPIRED` and `statusChangedAt`: Needs reply whose thread has `userReplied` (D11); Deadline whose `dueDate` is before yesterday in the user's time zone (due the 10th: shown on the 10th and 11th, gone on the 12th; no due date, never); Good to know whose last message is over 7 days old, unless the user put it back on the board (D21). Needs action and Skipped never expire; Done notes aren't touched. Logs counts only.
    - When it runs: queued by the job handlers after every first sync and history sync that finished (not after a skip or failure), and by a daily per-user schedule at 00:MM in the user's time zone (`lifecycleCron`), so deadlines roll over at the user's midnight. `scheduleUserJobs`/`unscheduleUserJobs` cover both schedules; the worker's reconcile adds and removes both.
    - For 5.3: re-analysis decides `status` again; a thread that gets a new message after its note expired must be able to reopen it.
    - Tests: 7 on Postgres (each rule, time zones on both sides of midnight, the override, other categories/users/Done untouched, re-runs, logs) and 7 handler tests (queued after done/resynced syncs, not after skips or failures).
    - Dev run: both users got a 00:0x schedule; the lifecycle ran for both after a sync and expired nothing, which is right for the seed notes (none replied, overdue or older than 7 days).
  - [x] 4.7 Sync status for the UI ("Sincronizado há 2 min", "Sincronizando…") and the "needs reconnect" state.
    - Done: `SyncStatus` shows one line under "Caixa conectada" in the sidebar, so it's on every screen until the board header (6.3) reuses it: "Sincronizado há 2 min" (green dot), "Importando os últimos 30 dias…", "Preparando a primeira sincronização…" or "Sincronizando…" (pulsing dot), a failed sync that will be retried ("Sincronizado há 2 h. A última tentativa falhou; tentando de novo."), and "Gmail desconectado.". The text comes from `syncView()` in `src/lib/sync-status.ts`, which the client runs so "há N min" stays current.
    - Needs reconnect: when Google refused the refresh token (account `NEEDS_RECONNECT`), or a sync failed in a way a retry can't fix (`gmail_forbidden…`, `gmail_bad_request`), the line asks to reconnect and shows a "Reconectar Gmail" button that runs the Google sign-in again. That sign-in sets the account back to ACTIVE; it now also (`resumeSync` in `src/server/auth/config.ts`) restores the user's schedules and queues a history sync right away when the first import was already done, instead of waiting for the next scheduled one.
    - Updates: `GET /api/sync-status` (401 without a session; no tokens or content) is polled every 5 s while something runs (D18) and every minute otherwise; polling stops for reconnect and disconnected. When a running sync finishes, the page calls `router.refresh()` so new notes appear. A "running" state more than 35 min old (the job's 30 min limit plus margin) is shown as idle, so a worker stopped mid-sync can't leave "Sincronizando…" forever.
    - Tests: view text for each state, the loader (stale states, no token fields selected), the component (5 s and 1 min polling, refresh after a sync, a failed request, no polling when nothing can change, the reconnect form, axe) and the reconnect sign-in.

- [ ] 5.0 Classification and summaries (prompts in versioned files)
  - [ ] 5.1 `thread-analysis` Zod schema: `category`, `skip_reason`, `title` (≤60), `summary` (≤220), `task` (≤60, Needs action only), `action_kind` (D9), `due_date`, `waiting_on_you`, `key_dates`, `timeline`, `why_flagged` (1–3), optional `companies` per sender for contacts. Tests for the limits and conditional fields.
  - [ ] 5.2 Prompt loader (reads `prompts/*.vN.md`, fills variables, returns the version ID) and `classify-thread.v1.md`, which takes the AI language from Settings. Tests.
  - [ ] 5.3 Process-thread job: fetch the bodies from Gmail (in memory only), clean, call the gateway, apply the category priority order and the Settings switches (incl. "Newsletters e promoções" → Good to know, D13), upsert one note per thread with the prompt version. After two failures, the gray fallback note "Não foi possível resumir". Tests with the fake adapter.
  - [ ] 5.4 No-LLM and failing-LLM behavior: threads wait as `pending`. When a connection is saved or recovers, all pending threads are enqueued. Existing notes are kept. Tests.
  - [ ] 5.5 Daily summary job at the user's chosen time and time zone, with `daily-summary.v1.md`: one paragraph plus the "No seu quadro" and "Ignorados" counts. D15. Tests.
  - [ ] 5.6 Labeled evaluation set (~20 fake threads covering all categories and skip reasons) and `pnpm eval`, which prints per-category accuracy for a provider you choose. Run by hand before prompt changes.

- [ ] 6.0 Board screen: notes, filters, daily summary, skipped strip and feedback buttons
  - [ ] 6.1 Board query: counts per filter, one active filter (default All), search by title, summary and person name, newest first. Tests.
  - [ ] 6.2 Note component: category colors and tags (Prazo dd/mm, D9 labels), relative time, title, summary, "A fazer:" line, initials, sender and company, message count, "Ler resumo", tilt (D14). Tests.
  - [ ] 6.3 Board page: date heading, sync status, search field, filter buttons with counts, "Mostrando X de Y notas", note grid. Matches the design.
  - [ ] 6.4 Daily summary card (black card, lime heading, two counts).
  - [ ] 6.5 Empty and error states: no LLM (D2), LLM error banner linking to Settings, first sync in progress, nothing on the board. Polling during first sync (D18).
  - [ ] 6.6 Note "⋯" menu (D3): "Não é importante" moves the note to Skipped, "Concluído" removes it. Both save a `FeedbackEvent`. Optimistic UI with undo in the toast. Tests.
  - [ ] 6.7 Skipped strip (total and chips per reason, "Ver ignorados") and the skipped list page (D7) with "Deveria estar no quadro", which saves a `FeedbackEvent`. Tests.

- [ ] 7.0 Conversation summary screen
  - [ ] 7.1 Loader that checks the thread belongs to the user (404 otherwise) and returns the stored LLM output plus thread details. Tests.
  - [ ] 7.2 Main column: tag, title, details (emails, people, date range, last message time), "Em resumo", "Esperando por você", "Datas importantes", "Como a conversa foi" (oldest first). Empty sections are hidden.
  - [ ] 7.3 Side column: "Pessoas nesta conversa" (name, role or company, replies from the user), "Por que está no seu quadro", and "Ver os e-mails originais no Gmail" (new tab, `rel="noopener noreferrer"`).

- [ ] 8.0 Contacts screen
  - [ ] 8.1 Contact extraction during sync from `From`, `To` and `Cc`: exclude the user's own address and no-reply patterns, apply D16 for the company. Tests.
  - [ ] 8.2 Status rules: "Esperando por você", "Precisa de ação", "Prazo dd/mm", "Em dia", "Sem contato" (no email in 30 days, at least 3 earlier emails from the user). Tests for each rule and their order.
  - [ ] 8.3 Contacts page: table with all columns, search (name, company, topic), status filters with counts, sideways scroll on narrow screens.

- [ ] 9.0 Custom boards
  - [ ] 9.1 Sidebar list of custom boards and the "Novo quadro" empty state: the question, a text box (10–500 chars) with a counter, three example goals, and "Montar quadro" (disabled while empty).
  - [ ] 9.2 Build job: `board-name.v1.md` (≤4 words) and `board-relevance.v1.md`, which scores non-skipped threads from the last 30 days in batches and pins scores ≥ 0.6 (D6). A progress state while it runs. Tests with the fake adapter.
  - [ ] 9.3 Built board page: "Quadro personalizado" tag, name, goal, how many emails were found, notes (same component), "Editar objetivo". The no-match empty state.
  - [ ] 9.4 New and updated threads from sync are scored against each active custom board. Tests.
  - [ ] 9.5 Edit goal (re-run matching and remove threads that no longer match), plus rename and delete through the header menu (D5). Deleting never touches the main board. Tests.

- [ ] 10.0 The remaining Settings sections, disconnect, and polish
  - [ ] 10.1 Settings page layout, autosave through server actions, and the "Salvo" toast.
  - [ ] 10.2 "Conta": Gmail address, "Conectado com Google · somente leitura", "Desconectar Gmail" with confirmation. Disconnect revokes the Google token, cancels the user's jobs and runs the D1 deletion. Tests.
  - [ ] 10.3 "O que vira post-it": one switch per category plus "Newsletters e promoções", applied to existing notes (D13). Tests.
  - [ ] 10.4 "Atualização e resumo": sync frequency and summary time dropdowns. Changing one reschedules that user's jobs. Tests.
  - [ ] 10.5 "Idioma e região" (AI language, time zone defaulting to the browser's) and "Aparência" (tilt switch, D14).
  - [ ] 10.6 Accessibility pass: automated axe checks on every screen, keyboard-only walkthrough, focus order, contrast (no #8C8C8C small text), 44 px targets.
  - [ ] 10.7 Mobile pass: every screen below 800 px (stacked sidebar, wrapping toolbars, contacts table scrolls sideways).
  - [ ] 10.8 `README.md`: local setup, Docker, creating the Google Cloud OAuth client in Testing mode with you as a test user, and running the web app and worker.
