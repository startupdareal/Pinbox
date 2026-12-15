# Tasks: Pinbox v10 — turning features on and off per user

Source: [`0010-prd-feature-access.md`](0010-prd-feature-access.md) · Builds on [`tasks-0005`](tasks-0005-prd-awaiting-reply.md), [`tasks-0006`](tasks-0006-prd-admin.md) and [`tasks-0008`](tasks-0008-prd-board-suggestions.md), and every decision up to D232 · Design: the artboards "Admin — Usuários" and "Quadro — cobrança e sugestões desativadas no admin" (`#artboard-MainLocked`) in the design artifact, plus `design/funcoes-admin-reference.png` and `design/funcoes-bloqueadas-quadro-reference.png` · Branch: `feat/feature-access`, from `feat/landing-v3` (PR #8), so the PR chain stays linear (#1 → … → #8 → #9).

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (`AGENTS.md`).

Hard rules:
- Turning a feature off never deletes data.
- Staff never see Gmail-derived text: no suggestion names and no follow-up text in the admin (PRD 0006, D192). The admin privacy guard keeps passing.
- A locked action never reaches the LLM: the check comes before any AI call or database write.
- Pinbox stays read-only: no new Google scope, nothing sent. No secrets in commits.

## Relevant Files

### Data (task 1)

- `prisma/schema.prisma` + a new migration: the `Feature` enum, `UserFeature` (`user_features`), `SET_FEATURE` in `AdminAction`, `AdminAccessLog.detail`, `UPGRADE_CLICK` in `FunnelEventName`. Also fixes `VIDEO_COMPLETE`'s comment, still "48 s" after PRD 0009.
- `src/server/account/features.ts` (new): `getFeatures(userId)` with React `cache`, `featuresFor(db, userId)` for jobs and tests, `setFeature(db, …)`.
- `src/lib/features.ts` (new, shared): the `Features` type, labels, `lockedLabel(features)` for the table's padlock, the copy for the locks.
- `src/env.ts`, `.env.example`, `src/instrumentation.ts`: the two new variables and the startup warning.
- `tests/guards/schema.test.ts`, `tests/db/features.db.test.ts` (new).

### Admin (task 2)

- `src/app/admin/usuarios/actions.ts`: `setUserFeature`.
- `src/server/admin/staff.ts`: `Staff` gets the `StaffMember.id`.
- `src/server/admin/users.ts`: features in `UserDetails`, and a `locked` list on each `UserRow`.
- `src/components/admin/users/UserDrawer.tsx`, `UsersScreen.tsx`, `labels.tsx`; `src/lib/admin-copy.ts`.
- `src/components/settings/SwitchRow.tsx`: reused, split if the admin row needs a different layout.
- `src/components/icons/Lock.tsx` (new): the one padlock SVG (PRD §6).
- `src/demo/admin.ts`: the demo's made-up users get features (D241).
- Tests: `actions.test.ts`, `UsersScreen.test.tsx`, `tests/db/admin-features.db.test.ts` (new), `tests/db/admin-privacy.db.test.ts`.

### Server locks (task 3)

- `src/server/awaiting/nudge-text.ts`, `src/server/awaiting/off-channel.ts`.
- `src/app/(app)/quadro/suggest-actions.ts` (`requestBoardSuggestions`, accept, dismiss, undo).
- `src/app/api/board-suggestions/route.ts`, `src/app/api/board-suggestions/seen/route.ts`.
- `src/server/jobs/handlers.ts` (`suggestBoards`), `src/server/boards/suggest.ts`.
- Tests next to each, plus a db test that a locked request writes nothing and makes no `LlmCall`.

### UI locks (task 4)

- `src/components/board/Note.tsx` (the locked waiting card), `BoardScreen.tsx`.
- `src/components/conversation/ConversationNudge.tsx`, `ConversationScreen.tsx` (the locked "Cobrar").
- `src/components/sidebar/SidebarView.tsx`, `Sidebar.tsx`, `src/server/queries/sidebar.ts`; `src/components/suggestions/SuggestBoards.tsx` (`?sugerir=1`).
- `src/server/queries/sync-status.ts`, `src/lib/sync-status.ts`, `src/components/sync/SyncStatus.tsx` (the flags and `router.refresh()`).
- `src/server/queries/board.ts`, `conversation.ts`: the flags passed down as booleans.
- `src/lib/funnel.ts`, `src/app/api/funnel/route.ts`, `src/server/funnel/events.ts`: `UPGRADE_CLICK`.
- `src/demo/*`: the demo passes both features on.

### Checks (task 5)

- The whole suite, `pnpm build`, `pnpm check:fonts`, axe on `/quadro` with both features off, the browser pass.

## Decisions (Open Questions, gaps, and changes to D1–D232)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### From the PRD (copied)

| # | Decision |
| --- | --- |
| D233 | Features are on unless a `UserFeature` row says `enabled = false`. Turning one back on keeps the row, with `enabled = true`. |
| D234 | Only ADMIN staff can change features. SUPPORT sees them, read-only. |
| D235 | With the follow-up off, waiting conversations are still detected and counted. Only their cards, their content and "Cobrar" are locked. |
| D236 | "Assine agora" goes to `NEXT_PUBLIC_UPGRADE_URL`. Until it is set, it opens an e-mail to `NEXT_PUBLIC_SUPPORT_EMAIL`. Both are new variables, because the app has no support contact today. |

### Open Questions in the PRD

| # | Question | Answer |
| --- | --- | --- |
| D237 | Where "Assine agora" goes, and which support e-mail. (OQ 1) | D236 as written (PRD default). Both variables start empty in `.env.example`; you set the real values. Until then the button is hidden and the logs warn at startup. |
| D238 | Should the sidebar note and the "Cobrar" snackbar also offer "Assine agora"? (OQ 2) | No (PRD default): both keep "Fale com o suporte do Pinbox para reativar.", as in the design, with "suporte" as the `mailto:` link when the e-mail is set. |
| D239 | Do new users start with a feature off? (OQ 3) | No (PRD default): everything is on, because no row means on (D233). |

### Gaps the PRD leaves open

| # | Gap | Decision |
| --- | --- | --- |
| D240 | Req. 16 says `GET /api/board-suggestions` "starts a batch", but since D202 the GET only reads a batch. Starting one is the server action `requestBoardSuggestions`. | Lock all of them: `requestBoardSuggestions` returns `{ ok: false, error: "FEATURE_LOCKED" }` before it creates a batch or a job; the GET poll and `POST …/seen` return 403 `{ error: "FEATURE_LOCKED" }`; accept, dismiss and undo return FEATURE_LOCKED. The `suggest-boards` job checks the flag when it starts, and marks the batch failed without an AI call if the feature is off. |
| D241 | The demo (`/demo`, D211) has no staff and no database. | The demo app keeps both features on. The demo's Usuários drawer shows "Funcionalidades" with working switches on its made-up users, kept in memory like the rest of the demo admin, so the section can be seen. Rafael and Camila start with one feature off each, as in the design. |
| D242 | Where the two variables are read. `NEXT_PUBLIC_*` values are inlined into the browser bundle at build time. | Read both on the server, through `getEnv()` (optional; a URL must be `https:`, an e-mail must look like one), and pass them down as props. Changing them then takes a restart, not a rebuild. The names stay as the PRD gives them. |
| D243 | Recording `UPGRADE_CLICK` "with the user id". The funnel route records browser events without a user, and the link leaves the page. | `navigator.sendBeacon` to `/api/funnel` with `{ event: "UPGRADE_CLICK" }`. The route accepts this name only from a signed-in user, and stores the user id with no session id. The other browser events don't change. |
| D244 | The sidebar's rule from PRD 0008 (D199): "Sugerir quadros" shows only with a working AI connection. | With the feature off, the locked button shows whatever the AI's state, because the point is that it's visible. With it on, D199 applies as before. |
| D245 | Open pages pick up a change through `/api/sync-status` (req. 22), but that poll stops while Gmail needs reconnecting (`pollMs: null`). | Keep that rule. On such a page the lock applies at the next page load, and the server checks (req. 12, 16) block the action meanwhile. |
| D246 | `changedByStaffId` and a staff member who later loses the role. | It stores the `StaffMember.id`, as the PRD says, as a plain UUID with no foreign key, like the access log's IDs (D161), so removing a staff member keeps the history. |
| D247 | The locked card's text and "Não preciso mais da resposta" / "Onde erramos?". | Not rendered at all, not only blurred (PRD §6): the blurred layer is a copy made of the tag, date, title, summary and "Aguardando:" line as plain text, with no link or button. It's `aria-hidden`. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

- The overlay's label: the PRD says "a white label", and the design draws black text on a white pill with a shadow. I'll follow the design: black on white passes contrast, and white text would sit on a blurred card.
- The design's "Assine agora" is a `<button>`; the PRD makes it a link (`<a>`), which is right for a URL or `mailto:`. I'll follow the PRD.

## Tasks

- [x] 1.0 Data
  - [x] 1.1 Migration: `Feature` (`FOLLOW_UP_NUDGE`, `BOARD_SUGGESTIONS`), `UserFeature` (`user_features`: `user_id` cascade, `feature`, `enabled`, `changed_by_staff_id`, `changed_at`; primary key `(user_id, feature)`), `SET_FEATURE`, `AdminAccessLog.detail` (nullable), `UPGRADE_CLICK`. No backfill (D233). Fix the `VIDEO_COMPLETE` comment. The schema guard tests still pass. Done: migration `20261214171440_v10_feature_access`. `user_features` has no foreign key on the staff ID (D246); `detail` is nullable text. `VIDEO_COMPLETE`'s comment now says 54 s. The schema guards and v6 table tests pass; a new `tests/db/features.db.test.ts` covers the table, the cascade, one row per user and feature, and `detail`.
  - [x] 1.2 `getFeatures(userId)` in `src/server/account/features.ts`: one query, React `cache`, `{ followUpNudge, boardSuggestions }`, missing row = on. `featuresFor(db, userId)` for jobs. Shared type and copy in `src/lib/features.ts`. Tests: defaults to on; one row off; both off; back on. Done: `src/lib/features.ts` (the `Features` type, `ALL_ON`, `featuresWithOff`, `offFeatures`, `featureCopy`, `lockedLabel`, `featureDetail`, `FEATURE_LOCKED`) and `src/server/account/features.ts` (`featuresFor`, `getFeatures` with `cache`, `setFeature`'s upsert). Unit tests 5, db tests 6: on by default, off, both off, back on with the row kept, other users ignored.
  - [x] 1.3 `NEXT_PUBLIC_UPGRADE_URL` and `NEXT_PUBLIC_SUPPORT_EMAIL` in `env.ts` (optional, validated, D242) and `.env.example` with a comment. A startup warning in `instrumentation.ts` that names the missing ones. Tests in `env.test.ts`. Done: both optional in `env.ts`, the URL must be `https:`, the e-mail must look like one; `missingContactVars()`; `instrumentation.ts` logs a warning naming the missing ones at startup. `.env.example` lists both, empty, with comments. `env.test.ts` +1.
- [x] 2.0 Admin
  - [x] 2.1 `setUserFeature(userId, feature, enabled)`: `requireStaff("ADMIN")` (D234), validate the inputs, upsert `UserFeature` with the `StaffMember.id` (D246), write `SET_FEATURE` with the detail ("FOLLOW_UP_NUDGE=off"), revalidate. Returns ok, not allowed, or failed. Tests: ADMIN upserts and logs; SUPPORT gets the 404 and nothing changes; bad input; data untouched (req. 8).
    Done: `setUserFeature` in `src/app/admin/usuarios/actions.ts`. SUPPORT gets `"not_allowed"` (no log row, no write) instead of a 404, so the drawer can say why; non-staff still get the 404 from `requireStaff`. Unknown users and bad input return `"failed"`. `logAccess`/`staffAccess` take a `detail`; `Staff` carries `memberId` (the StaffMember id). No `revalidatePath`: the drawer and table update on the client, so the list doesn't log another SEARCH_USERS. Tests: `actions.test.ts` (+5), and `features.db.test.ts` checks that switching both features off and on keeps post-its, follow-ups and suggestions (req. 8).
  - [x] 2.2 `Lock.tsx`, the one padlock (`aria-hidden` SVG).
    Done: an existing `LockIcon` (sidebar privacy line) took the design's shape, so there is one padlock everywhere; no separate `Lock.tsx`.
  - [x] 2.3 The drawer's "Funcionalidades" section between "Conexões" and "Uso nos últimos 30 dias" (req. 5–6): title, explanation, the `#F9F9F9` list, each row's label, description, bold state line and switch (the Configurações switch, labelled by the row). On change: optimistic, back on failure with "Não deu para salvar. Tente de novo."; on success the snackbar "{Label} desativada para {nome}. Registrado no log de acesso." SUPPORT: `aria-disabled` gray switches and "Só administradores podem mudar."
    Done: `FeaturesSection` in `UserDrawer.tsx`; `UserDetails.features`; `UserActions.setUserFeature`; `canEditFeatures` from the page (ADMIN). `Switch` gained `readOnly` (`aria-disabled`, gray-500 track, still focusable). One change at a time. Tests in `UsersScreen.test.tsx`: order of sections, names and descriptions, save + snackbar, rollback on failure, SUPPORT read-only with axe.
  - [x] 2.4 The padlock in the users table (req. 7): a 22 px `#F3F3F3` tile, `role="img"`, `aria-label` and `title` from `lockedLabel()`.
    Done: `UserRow.off` (selected as `features where enabled = false`); `LockedFeatures` next to the name. A saved switch updates the row without `router.refresh()`.
  - [x] 2.5 The demo admin (D241). The admin privacy guard and its db test still pass.
    Done: `demoUserActions.setUserFeature` stores the change in the demo state (`accountFeatures`); Rafael Pinto has the follow-up off and Camila Duarte the suggestions off by default. The guard's reviewed list now includes `@/server/account/features` (user_features only); `admin-privacy.db.test.ts` covers SET_FEATURE and its detail.
- [x] 3.0 Server locks
  - [x] 3.1 `writeNudgeText` and `nudgeOffChannel` return `{ ok: false, error: "FEATURE_LOCKED" }` first thing when `followUpNudge` is off: no Gmail read, no LLM call, no write (req. 12). Detection in sync is unchanged (D235); a test proves `FollowUp` rows are still made.
    Done: both check `featuresFor` before anything else and return `{ ok: false, error: "FEATURE_LOCKED" }`; `writeNudge` and `markNudgedOffChannel` pass the error on, so the client can show the req. 11 snackbar (task 4). Undoing an off-channel mark stays open: it only removes the row the click just made. `openCycle` doesn't read the flags, and the db test opens a cycle with the feature off.
  - [x] 3.2 The board-suggestion locks (req. 16, D240): the start action, the GET poll, `seen`, accept, dismiss, undo, and the job.
    Done: the four server actions check `getFeatures` before reading the input; `requestBoardSuggestions` answers `{ state: "locked", error: "FEATURE_LOCKED" }` (the start type has `state`, not `ok`); accept, dismiss and undo answer `{ ok: false, error: "FEATURE_LOCKED" }`. The GET poll and `seen` answer 403 `{ error: "FEATURE_LOCKED" }` through `featureLocked()` in `server/account/features.ts`. The job returns `{ status: "FEATURE_LOCKED" }` without an AI call and completes; the panel can't see the batch anyway, since its poll is a 403. The panel shows its error state on "locked" until task 4 locks the button.
  - [x] 3.3 Db tests: with each feature off, a call to each entry point makes no `LlmCall` row and changes no row (PRD §8: 0 locked actions reach the LLM).
    Done: `tests/db/feature-locks.db.test.ts` (8 tests): every entry point with its feature off leaves `llm_calls`, nudges, follow-ups, suggestions, boards and notes unchanged, calls neither Gmail nor the AI and queues no job. Each lock leaves the other feature working. The route tests have a 403 case each.
- [x] 4.0 UI locks
  - [x] 4.1 The flags reach the pages: the board and conversation loaders and the sidebar read `getFeatures` and pass booleans down (PRD §7). The demo passes both on.
    Done: `loadSyncStatus` reads the flags with the sync status, so the board and the sidebar get them from the query they already make (`sync.features`); the conversation and custom board pages call `getFeatures`. `getContact()` reads the two variables on the server (D242). The demo passes nothing, so everything is on. Waiting post-its pinned to custom boards lock too, and a resolved waiting post-it locks like an open one: both show the same content.
  - [x] 4.2 The locked waiting card (req. 9–10, D247): same shell and dashed border, the blurred `aria-hidden` copy, the `role="note"` overlay with the 48 px padlock circle, "Cobrança de resposta desativada" and "Assine agora" (req. 19–20). The "Aguardando · N" filter and the daily summary stay (D235).
    Done: `LockedAwaitingNote` in `Note.tsx`: the dashed shell with `overflow-hidden`, a blurred `aria-hidden` plain-text copy (no heading, link or button), and the `role="note"` overlay named by its label; the article is named by the label too. The filter count and the daily summary are untouched.
  - [x] 4.3 "Assine agora": the upgrade URL, else `mailto:` with the subject "Quero assinar o Pinbox", else hidden. `UPGRADE_CLICK` through the funnel route (D243).
    Done: `UpgradeLink` (`components/features`), `upgradeHref()` in `lib/features.ts`. The beacon sends `{ name: "UPGRADE_CLICK" }` (the funnel body uses `name`); the route takes it from signed-in users only and stores the user id with no session id. Not sent in the demo.
  - [x] 4.4 The locked "Cobrar" on `/conversa/[id]` (req. 11): `#F3F3F3`, `#595959`, the padlock, `aria-disabled`, the `aria-label`; a click opens no dialog and shows the snackbar with the detail line, "suporte" a `mailto:` link when the e-mail is set. The same if the server answers FEATURE_LOCKED from an open dialog (req. 22).
    Done: `ConversationNudge` `locked`; `showNudgeLocked()` (6 s, so the "suporte" link can be reached; the toast's `detail` now takes a node). On the board and the conversation page a FEATURE_LOCKED answer from an open dialog closes it, shows the snackbar and refreshes.
  - [x] 4.5 The locked "Sugerir quadros" on every app page (req. 14, D244): `#F3F3F3`, `#595959`, the wand at 45%, the 26 px padlock tile instead of "IA", `aria-disabled`, the `title` and `aria-label`. A click toggles the `aria-live` note; the panel never opens. `?sugerir=1` does nothing and is removed (req. 15).
    Done: `LockedSuggestBoards` in `SuggestBoards.tsx`, shown instead of the normal button whenever `suggestLocked`, even without an AI connection (D244). The note is an `aria-live` line that is always in the page. `?sugerir=1` goes through the same `OpenFromLink` with an empty handler. A `locked` answer to an open panel closes it and refreshes.
  - [x] 4.6 `/api/sync-status` returns the flags; `SyncStatus` calls `router.refresh()` when one changes (req. 22, D245).
    Done: `/api/sync-status` returns `features` (from `loadSyncStatus`); `SyncStatus` refreshes when either flag differs from the last one it saw. No poll while Gmail needs reconnecting, as before (D245).
  - [x] 4.7 Tests: locked cards with no link or button inside the blurred part; the overlay's note and link; "Cobrar" locked; the sidebar's locked button and no panel; `?sugerir=1` ignored; the refresh on a changed flag; axe on each.
    Done: `Note.test.tsx` (+4), `BoardScreen.test.tsx` (+3), `ConversationNudge.test.tsx` (+1), `SuggestBoards.test.tsx` (+4), `SidebarView.test.tsx` (+2), `SyncStatus.test.tsx` (+1), `sidebar.test.ts` (+1), `funnel/route.test.ts` (+1); axe on each locked view.
- [ ] 5.0 Checks
  - [x] 5.1 The full run: prettier, typecheck, lint, unit, ui, db, `pnpm build`, `pnpm check:fonts`.
    Done: prettier on the branch's files, typecheck, lint, unit + ui 1886, db 451, `check:fonts`, `pnpm build`: all pass.
  - [ ] 5.2 axe on `/quadro` with both features off, in the browser (PRD §7), at 1440 and 320 px.
    Waiting for the owner: the browser pane isn't signed in. In jsdom, axe passes on the locked board cards, the locked "Cobrar" and the locked sidebar button.
    Stand-in done on `/demo-free/quadro` (the same screens, both features off), with axe-core in the dev server's page:
    - At 1440 px: 0 violations, on the whole board and with `?filtro=aguardando` (all 3 locked cards and their 3 "Assine agora" links).
    - At 320 px: 0 violations and no sideways scroll.
    - Left undecided by axe: color contrast on the blurred text, which the padlock note overlaps (`bgOverlap`); that part is `aria-hidden` and has nothing focusable. At 320 px, also two padlock labels under the dev-tools button or off-screen; they are black on white (21:1).
    Still for the owner: the same run on the real `/quadro`, signed in.
  - [ ] 5.3 A browser pass on a local test user: switch each feature off and on in `/admin/usuarios` and see the lock appear on an open board within 60 s, the padlock in the table, and the `SET_FEATURE` rows (counts and actions only). This needs a signed-in staff account in the browser pane: if it still isn't signed in, this step waits for you, like PRD 0008's 7.2.
    Waiting for the owner, as above. Checked on the demo admin instead: the section, a switch's toast and the table padlock's name update at once.
  - [x] 5.4 `design-changes.md` section 15 (not committed), and the PR description.
    Done: section 15 in `design-changes.md` (not committed); the PR body is in the scratchpad.
