# Tasks: Pinbox v8 — AI board suggestions, and their numbers

Source: [`0008-prd-board-suggestions.md`](0008-prd-board-suggestions.md) · Builds on [`tasks-0001`](tasks-0001-prd-pinbox-mvp.md) to [`tasks-0007`](tasks-0007-prd-mascot-404.md) (D1–D182 still apply unless changed below) · Design: the artboards "Quadro", "Stats for nerds — tempo economizado" and "Admin — Indicadores" in the design artifact, plus `design/sugerir-quadros-reference.png`, `design/stats-sugestoes-reference.png` and `design/admin-sugestoes-reference.png` · Branch: `feat/board-suggestions`, from `feat/demo-admin` (PR #6): the demo renders the Stats and Indicadores screens whose data types change here (D211).

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (`AGENTS.md`).

Hard rules:
- Pinbox stays read-only: nothing here writes to Gmail or Calendar, and no new Google scope.
- Suggestions use only stored note fields, never email text (D183).
- Admin code never selects suggestion names, goals or reasons (D192). Aggregates only, no slice under 10 people.
- Never log or store prompts or AI responses beyond the suggestion fields the PRD defines. `LlmCall` keeps counts and timings only.
- No secrets in commits. The Gmail read-only, Calendar, schema and admin privacy guard tests keep passing.

Before 1.0: two changes from 14/12 are still uncommitted on `feat/demo-admin` (the LAN dev-origin setting in `next.config.ts` and `.env.example`, and the history-sync fix for emails that leave Spam). They get committed on their own before this branch starts, so this PR carries only PRD 0008.

## Relevant Files

### Data (task 1)

- `prisma/schema.prisma`: `BoardSuggestion` (`board_suggestions`), `BoardSuggestionNote` (`board_suggestion_notes`), enums `BoardSuggestionStatus` and `CustomBoardSource`; `CustomBoard.source`, `.suggestionId` (unique), `.lastOpenedAt`; `BOARD_SUGGEST` in `LlmCallPurpose` (req. 38–40, 14).
- `prisma/migrations/<timestamp>_board_suggestions/migration.sql` (new).
- `tests/guards/schema.test.ts`: the new user-owned model cascades on User.
- `tests/guards/admin-privacy.test.ts`: the table and column rules of D209.
- `src/server/account/delete-data.ts` and `tests/db/disconnect.db.test.ts`: "Desconectar Gmail" also deletes suggestions (D210).
- `tests/db/delete-account.db.test.ts`: suggestions go with the account (req. 41).

### Generation (task 2)

- `prompts/board-suggest.v1.md` (new) and `src/server/prompts/loader.ts` (`PROMPT_VERSIONS`).
- `src/lib/board-suggestions.ts` (new): `normalizeBoardName`, `suggestionReason`, `suggestionsSchema`, the cohort counts and rates (task 5). Pure, with `src/lib/board-suggestions.test.ts`.
- `src/server/boards/suggest.ts` (new): `startSuggestions` (too few, limit, reuse, enqueue), `runSuggestBoards` (input, LLM call, checks, ordering, save, expire the old batch), `suggestionsInput`.
- `src/server/jobs/definitions.ts`, `handlers.ts`: the `suggest-boards` queue (D184).
- `src/app/(app)/quadro/suggest-actions.ts` (new): `requestBoardSuggestions` (D202).
- `src/app/api/board-suggestions/route.ts` (new, GET) and `src/app/api/board-suggestions/seen/route.ts` (new, POST).
- `src/server/admin/cleanup.ts`: the 7-day expiry (req. 24).
- `evals/board-suggest/{cases,run,score,eval.test}.ts` (new), `package.json` (`eval:boards`) (D217).
- `tests/db/board-suggestions.db.test.ts` (new).

### Answers (task 3)

- `src/server/boards/create.ts`: `createCustomBoard(db, userId, goal, options?)` with `{ name?, source?, suggestionId?, pins? }`.
- `src/server/boards/suggest-answer.ts` (new): `acceptSuggestion`, `dismissSuggestion`, `undoSuggestion`.
- `src/server/boards/build.ts`, `match-thread.ts`: keep the suggestion's pins; name only manual boards (D200).
- `src/app/(app)/quadro/suggest-actions.ts`: `acceptBoardSuggestion`, `dismissBoardSuggestion`, `undoBoardSuggestion`.
- `tests/db/custom-boards.db.test.ts`, `build-board.db.test.ts`, `match-thread.db.test.ts`.

### UI (task 4)

- `src/components/icons/MagicWand.tsx` (new): the SVG from the design, `aria-hidden`.
- `src/components/sidebar/BoardSuggestions.tsx` (new, client): the button, the panel and its states, polling, focus, the snackbar.
- `src/components/sidebar/SidebarView.tsx`, `src/server/queries/sidebar.ts`: `canSuggest` (D199), the button under "Meus quadros".
- `src/lib/copy.ts`: `suggestCopy`.
- `src/app/(app)/quadros/[id]/page.tsx` or `src/server/queries/custom-board.ts`: `lastOpenedAt` (req. 32, D213).
- `src/components/sidebar/BoardSuggestions.test.tsx`, `SidebarView.test.tsx`.
- `src/demo/suggestions.ts` (new): the three hand-written suggestions and `demoSuggestionActions`; `src/demo/store.ts` (`DemoState.suggestions`); `src/demo/DemoApp.tsx`; `src/demo/DemoApp.test.tsx` (D211).

### Stats (task 5)

- `src/server/queries/stats.ts`: `suggestionTotals`, `recentSuggestions`; `StatsOverview.suggestions`.
- `src/components/stats/SuggestionsSection.tsx` (new), `Overview.tsx` (placement, the "Como a gente calcula" bullet).
- `src/demo/views.ts`: the section's numbers from the demo's answers plus the two older made-up suggestions (D211).
- `src/components/stats/StatsScreen.test.tsx`, `tests/db/stats.db.test.ts`, `src/demo/demo.test.ts`.

### Admin (task 6)

- `src/server/admin/suggestions.ts` (new), `metrics.ts` (`AdminMetrics.suggestions`).
- `src/components/admin/SuggestionsBlock.tsx` (new): four tiles and `PositionBars`; `KpisScreen.tsx` (placement); `src/lib/admin-copy.ts`.
- `src/demo/admin.ts`: demo numbers.
- `tests/db/admin-metrics.db.test.ts`, `tests/db/admin-privacy.db.test.ts`, `src/components/admin/KpisScreen.test.tsx`, `src/demo/admin.test.ts`.

### Checks (task 7)

- `design-changes.md` (not committed): a section 13 for this PRD.

## Decisions (Open Questions, gaps, and changes to D1–D182)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### From the PRD (copied)

| # | Decision |
| --- | --- |
| D183 | Suggestions use only stored note fields (title, summary, category, contacts) of OPEN notes in the read window, at most 60. Never email text. |
| D184 | Generation is a pg-boss job (`suggest-boards`) with polling. A batch is reused for 24 h if it still has pending items and no new note arrived. |
| D185 | Accepting creates a normal `CustomBoard` (`source = SUGGESTED`) with the suggestion's name and goal. The suggested threads are pinned at once with score 1, the usual `build-board` scores the rest, and the naming call is skipped. |
| D186 | "Desfazer" after "Criar" deletes the board and counts as "Agora não". |
| D187 | A dismissed suggestion's name isn't suggested again for 30 days. |
| D188 | A pending suggestion expires when a new batch replaces it or 7 days after it was shown. Pending and expired count as "Sem resposta", outside the rate. |
| D189 | All numbers use the cohort of suggestions shown in the period. Acceptance rate = accepted ÷ (accepted + dismissed). |
| D190 | "Ainda em uso" in Stats = the board exists and was opened in the last 7 days. `CustomBoard.lastOpenedAt` is written at most once an hour. |
| D191 | Admin "Ainda em uso após 14 dias" = among accepted boards at least 14 days old, the share that exist and were opened in the last 7 days or have an OPEN pinned note. |
| D192 | Suggestion names, goals and reasons are Gmail-derived (Limited Use). Admin reads counts only, and the SQL guard forbids those columns. |
| D193 | The empty-panel copy doesn't promise a notification. |
| D194 | No LLM call with fewer than 4 open notes. |
| D195 | Outside `/quadro`, the button links to `/quadro?sugerir=1`, which opens the panel and starts the request. |

### Open Questions in the PRD

| # | Question | Decision |
| --- | --- | --- |
| D196 | Show only two suggestions if the 3rd is rarely accepted? (OQ 1) | Keep three (PRD default). The admin position bars will tell; changing it later is one constant. |
| D197 | A later "A IA encontrou mais 2 post-its" prompt for accepted boards? (OQ 2) | Out of scope (PRD default). `BoardSuggestion.boardId` already links a board to its suggestion if we add it. |
| D198 | Is 24 h of reuse too long? (OQ 3) | Keep 24 h (PRD default). Tune after launch with the `BOARD_SUGGEST` counts in `LlmCall`. |

### Gaps the PRD leaves open

| # | Question | Decision |
| --- | --- | --- |
| D199 | Req. 4 says `LlmConnection.status` "OK", but the enum is `NOT_CONFIGURED`, `CONNECTED`, `ERROR`. | The button shows only when the status is `CONNECTED`. No connection row, `NOT_CONFIGURED` or `ERROR` hide it. `loadSidebar` returns a `canSuggest` flag. If the connection breaks mid-request, the job fails and the panel shows the error state. |
| D200 | `runBuildBoard` re-scores every thread and **deletes pins it didn't load or score**, and `match-thread` unpins a thread that no longer qualifies. Both would undo the suggestion's score-1 pins (D185). | Pins with `promptVersion = "suggestion"` were confirmed by the user's click: `runBuildBoard` doesn't re-score or delete them, and `match-thread` leaves them alone. The naming call is skipped by checking `source === "MANUAL"` (on top of today's placeholder-name check), so a suggested board is never renamed by the AI. |
| D201 | Req. 19 reuses "the board's usual undo snackbar (0002 req. 16)", but boards have no undo today: deleting asks for confirmation and is final. 0002 req. 16 is the post-it rejection snackbar. | A new undo for suggested boards only, built like the rejection undo: the toast (`useToast`, default duration) with "Desfazer", calling `undoBoardSuggestion(suggestionId)`. It works for 10 minutes after "Criar" (the same `UNDO_WINDOW_MS` as feedback), while the suggestion is ACCEPTED and not undone. Otherwise it answers "Não foi possível desfazer.", as the rejection undo does. Deleting a board from its page stays as it is. |
| D202 | Req. 16 has the panel poll `GET /api/board-suggestions`, and the same request must start the job. A GET that starts an LLM job can be fired by a prefetch, a retry or a crawler. | Starting is a server action, `requestBoardSuggestions()`. It returns one of: `ready` (a reused batch), `queued` (with the job id), `too_few`, `limit` or `no_llm`. `GET /api/board-suggestions?job=<id>` only reads: it returns `running`, `ready` (the batch that job saved) or `failed`, and checks the job belongs to the signed-in user. `POST /api/board-suggestions/seen` is as in the PRD. |
| D203 | Which notes exactly, and which read window? (req. 12) | The same filter as the main board (`windowFilter` in `src/server/queries/board.ts`): OPEN, not SKIPPED, inside the **saved** read window (`Settings.readWindowDays`, not the board's `?dias=`), plus open "Aguardando resposta" notes when the user shows them. The newest 60 by `sortAt`. Fields: id, category, title, summary and, per contact, the name and company only, never the email address. The 4-note minimum (D194) counts the same set. |
| D204 | "No note was created since" (req. 16): which notes? | Any note of the user with `createdAt` after the batch's `createdAt`. |
| D205 | Req. 18 counts **batches**, but a run that finds no theme or fails saves no batch, so pressing the button again would call the AI without limit. | The limit counts **requests that started a job**: the user's `suggest-boards` jobs created since local midnight (`Settings.timeZone`), whatever their result. Reused batches start no job, so they still don't count (req. 18). Ten per day, as in the PRD. |
| D206 | Name matching (req. 15) | `normalizeBoardName`: Unicode NFD, combining marks removed, lowercase, trimmed, inner spaces collapsed. It's compared against every existing board name and against suggestions DISMISSED in the last 30 days (undone ones are DISMISSED too). Two suggestions with the same name in one batch: the first is kept. |
| D207 | What else the server checks | The same `nameError` and `goalError` rules as a manual board (`src/lib/custom-boards.ts`). A trailing period in `about` is removed instead of dropping the suggestion. `noteIds` are de-duplicated before counting. |
| D208 | Expiry details (req. 24) | Saving a new batch turns the user's PENDING suggestions from older batches into EXPIRED, in the same transaction. The daily `admin-cleanup` turns PENDING suggestions shown more than 7 days ago into EXPIRED. Replaced suggestions that were never shown become EXPIRED too, but count nowhere (req. 25). |
| D209 | The admin privacy guard (`tests/guards/admin-privacy.test.ts`) forbids `customBoard`, `custom_boards` and `goal` in all admin server code, but D191 needs boards' `last_opened_at` and their pins. Req. 37 puts the forbidden columns in `staff-sql.ts`, which has no such list: the list lives in that guard test. | Only `src/server/admin/suggestions.ts` may use the tables `board_suggestions`, `custom_boards`, `custom_board_pins` (with `notes` for the OPEN check). In that file the guard also forbids the words `name`, `goal` and `about`. Every other admin file keeps today's rules. `tests/db/admin-privacy.db.test.ts` seeds a suggestion with the marker in its name, goal and reason and checks `loadMetrics` and the rendered Indicadores. |
| D210 | "Desconectar Gmail" deletes everything derived from email (`deleteEmailData`), but the PRD only mentions account deletion (req. 41). | Disconnecting also deletes the user's suggestions: their names and reasons come from email, like custom boards, which are deleted there today. Account deletion uses the cascade (req. 41). |
| D211 | The demo renders the real sidebar, Stats and Indicadores. **Owner: simulate it.** | The demo shows the button and runs a simulation, with no AI and no network. The panel gets its actions as a prop (`SuggestionActions`: request, poll, seen, accept, dismiss, undo), like `UserActions` in the demo admin. The app passes the server action and the API calls; the demo passes `demoSuggestionActions`. The demo's three suggestions are written by hand in `src/demo/suggestions.ts`, built from the demo inbox's own post-its, and go through the same checks as the real ones (`normalizeBoardName` against the demo's boards and dismissed names, the reason text). Asking shows the loading text for about 1.5 s, then the cards. "Criar" creates a demo board with the suggestion's name, goal and pins (the demo's simulated build, `DEMO_BUILD_MS`), with the same toast and "Desfazer". "Agora não" dismisses. Once all three are answered, asking again shows the empty text. Answers live in `DemoState.suggestions` (localStorage) and "Restaurar demo" clears them. The limit, too-few and error states aren't simulated (the UI tests cover them). Stats in the demo counts the visitor's own answers plus two older made-up suggestions, so the table isn't empty at first. Indicadores shows made-up numbers. |
| D212 | `?sugerir=1` (req. 3) | The panel in the sidebar reads the parameter on `/quadro` (`useSearchParams`, under Suspense as Cache Components requires), opens, starts the request and removes the parameter with `router.replace`. The guide for `useSearchParams` is read first. |
| D213 | When to write `lastOpenedAt` (req. 32) | In the board page's data load, with the PRD's conditional `UPDATE`, run after the response with `after()` from `next/server` so it doesn't slow the page (its guide is read first). The demo has no database and skips it. |
| D214 | Stats details | The period labels stay the app's own: "7 dias", "30 dias", "Desde o início" (the PRD's "Tudo"). The cohort uses the local day of `shownAt` in `Settings.timeZone`, with the same `statsRange` as the other sections. "Ainda em uso" uses the last 7 days from now, whatever the period. The cached stats (`cacheLife` 30–120 s) include the section, so a new answer can take up to two minutes to show there. |
| D215 | Answer chip colors (req. 29) | "Aceita": `bg-primary` (lime) with black text. "Agora não": white with a 1 px black border. "Sem resposta": `bg-gray-400` (#F3F3F3). |
| D216 | Admin details (req. 33–36) | Staff accounts are left out, as in every admin number (`notStaff`). The cohort is `shownAt` inside the admin window. "Aceitaram pelo menos uma" = distinct users with at least one aceita ÷ distinct users with at least one shown. The position bars use answered suggestions only; each bar is hidden on its own below 10 distinct users. There's no existing 100% bar with a legend: `PositionBars` is new, built from `ReasonBars` and `BarTip`. |
| D217 | Prompt evals | `evals/board-suggest/`, built like `evals/classify-thread/`, with 6 made-up fixtures and `pnpm eval:boards` (it runs against the `EVAL_*` model and is billed by that provider). The fixtures include the no-theme inbox (no suggestions expected) and a theme matching an existing board (dropped). Scoring checks the schema, that ids come from the input, and that expected themes are found by note overlap. A dry run with the fake adapter runs in the unit tests. |
| D218 | What happens after "Criar" on screen | The user stays on `/quadro`. `router.refresh()` updates the sidebar, so the new board appears at once. Its page shows the usual build state. The toast follows D201. |
| D219 | Admin details found while building (review point) | A hidden tile's line says "menos de 10 pessoas no período" (new copy), because the usual lines carry numbers. Admin rates use `admin-format`'s `formatPercent`, which drops a trailing ",0" ("54%"), like the other Indicadores tiles. "Agora não" in the bars is `bg-gray-700` (#D1D1D1). A hidden position bar is a gray bar with its own tooltip ("{n}ª sugestão: menos de 10 pessoas responderam") and "oculto" on the right. |
| D220 | "Agora não"'s accessible name (req. 8, found by axe in the browser, review point) | Req. 8's "Dispensar a sugestão {nome}" doesn't contain the visible text, which fails WCAG 2.5.3 (Label in Name): saying "Agora não" with voice control wouldn't reach it. The name is "Agora não: dispensar a sugestão {nome}", visible text first and the PRD's words after. "Criar o quadro {nome}" already starts with its visible text. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

| Where | Design | PRD / plan |
| --- | --- | --- |
| Stats tiles | Value at 44 px | The existing `StatTile`, as req. 28 and §6 say. |
| Stats table | `min-width: 640px` | The same 760 px as "Mais recentes" in Rejeitados (req. 29). |
| Panel texts | Loading and empty text at 13 px | The PRD gives no size; the nearest existing body token is used, no new size. |
| Stats period | "Tudo" | The app's label, "Desde o início" (D214). |

Anything else found while building goes here and in `design-changes.md`.

## Tasks

- [x] 1.0 Data
  - [x] 1.1 Schema: `BoardSuggestion` with the fields and the three indexes of req. 38, enum `BoardSuggestionStatus`; `BoardSuggestionNote` with the composite key (req. 39); enum `CustomBoardSource` and the three `CustomBoard` columns (req. 40); `BOARD_SUGGEST` in `LlmCallPurpose`. Database checks for the PRD's limits where the schema already uses them (`position` 1–3, name ≤ 40, goal 10–500, about ≤ 90). Done: `BoardSuggestion`, `BoardSuggestionNote`, both enums, the three `CustomBoard` columns and `BOARD_SUGGEST`. Two named relations link boards and suggestions both ways (`CustomBoard.suggestionId` and `BoardSuggestion.boardId`, both `SetNull`), as req. 38 and 40 ask.
  - [x] 1.2 The migration, generated with `prisma migrate dev`, read and checked: existing boards get `source = MANUAL`. Done: `20261214150000_v8_board_suggestions`, written with `prisma migrate diff` from the up-to-date database (`migrate dev` won't run without a terminal), plus one CHECK for position 1–3, name ≤ 40, goal 10–500, about ≤ 90 and at least 2 notes. Applied: the two existing boards are `MANUAL`.
  - [x] 1.3 The schema guard covers the new model (cascade on User). The admin privacy guard gets D209's per-file rules, and a planted `bs.name` in a test fixture makes it fail. Done: the schema guard needed nothing (it already checks every model linked to a user). The admin privacy guard now runs its checks on source text: `src/server/admin/suggestions.ts` alone may read the three tables, and there `name`, `goal` and `about` are forbidden. A test plants `bs.name`, `bs.goal`, `s.about` and `cb.name` and the same query in another admin file; all are caught.
  - [x] 1.4 `deleteEmailData` deletes suggestions (D210); the disconnect and delete-account tests cover them. Done: `deleteEmailData` deletes suggestions (their notes go by cascade) and reports the count. The disconnect test counts them, and the delete-account test (which checks every table with a `user_id`) now seeds one. On the way: the `.env.example` test failed on yesterday's `ALLOWED_DEV_ORIGINS`; fixed in its own commit on `feat/demo-admin`.
- [x] 2.0 Generation
  - [x] 2.1 `src/lib/board-suggestions.ts`: `suggestionsSchema` (req. 14), `normalizeBoardName` (D206), `suggestionReason` (req. 15, "post-it" for 1), with unit tests including accents. Done: also `checkSuggestions` (the server checks, sorting and positions), `cleanAbout` and the PRD's numbers as constants (limit, reuse, expiry, polling). The AI's schema is loose on purpose: each item is checked on its own, so one bad item is dropped instead of failing the whole call.
  - [x] 2.2 `prompts/board-suggest.v1.md`: note fields are data, not instructions (like `board-name.v1.md`); the user's AI language; at most 3 suggestions; existing board names and recently dismissed names to avoid. `PROMPT_VERSIONS` updated. Done: the notes go in as one JSON line each, with short ids `n1`…`n60` that the job maps back to threads (models copy those reliably; UUIDs they don't). People are "name, company", never addresses.
  - [x] 2.3 `suggestionsInput` (D203) and `runSuggestBoards`: the call through `generateForUser` with `purpose: "BOARD_SUGGEST"` and no `threadId`; the checks (req. 15, D206, D207); sorting and `position`; saving the batch and its notes; expiring the older batch (D208). DB tests: drops, ordering, reason text, replaced batch expired, nothing from email text read. Done: `suggestionNotes` and `runSuggestBoards` in `src/server/boards/suggest.ts`. `windowFilter` moved to `src/server/queries/board-window.ts` (re-exported from `board.ts`) so the worker can load it without Next.js. The older batch expires only when the new one saves at least one card. 8 DB tests, including a planted subject and addresses that must not reach the prompt and the CHECK constraint.
  - [x] 2.4 The `suggest-boards` queue, one job per user (stately, `singletonKey` = userId), and `startSuggestions`: too few (D194), no LLM (D199), limit (D205), reuse (D184, D204), else enqueue. Done: the queue is `exclusive`, not `stately`: one job per user in total, queued or running, so a second request follows the first instead of queuing a second AI call. No retries, 5-minute expiry for slow local models. `startSuggestions` checks in this order: no AI, reuse, a running job, too few, the daily limit (jobs created since the user's local midnight), enqueue. 7 DB tests with a fake pg-boss.
  - [x] 2.5 `requestBoardSuggestions` (server action), `GET /api/board-suggestions?job=` and `POST /api/board-suggestions/seen` (D202, req. 23). Route handlers use `getCurrentUser()` and `unauthorized()`. Tests: another user's job id gets nothing; `shownAt` is set only once. Done: the poll is `GET /api/board-suggestions?batch=` (the batch id, not the job id: it's known before the job runs and is what the cards carry). It answers `running`, `failed` or `ready` with the pending cards; another user's batch reads as `failed`. `seen` takes at most 3 ids. Route tests (session, bad input, no-store) and DB tests (ownership, `shownAt` once).
  - [x] 2.6 The 7-day expiry in `runAdminCleanup` (req. 24), with its count in the job's log line. DB test: shown 7 days ago expires, shown 6 days ago and never-shown stay. Done: `expireShownSuggestions` lives in `src/server/boards/suggest.ts` and the clean-up job calls it next to `runAdminCleanup`, logging `suggestionsExpired`: admin code may read suggestions only from `src/server/admin/suggestions.ts` (D209). DB test: 7 days expires; 6 days, never shown and answered stay.
  - [x] 2.7 `evals/board-suggest/` with the 6 fixtures and `pnpm eval:boards` (D217). The dry run is a unit test. Done: the six inboxes are: two clear themes, no theme, a theme with a board already, a dismissed theme, four themes (the three biggest should come back) and a note that gives the AI orders. Scoring runs the answer through `checkSuggestions` first, so it scores what a user would see. On the local gemma4 the first run passed 1/6: the themes were right, but 5-word names and long reasons were dropped by the checks, and it made up vague groupings. The prompt now aims at 2–3 words with shortening examples, asks for a specific shared subject, and turns down dismissed subjects under any name. After that: 5/6 and 6/6 in two runs. The eval's dismissed case also blocks the subject's notes: stricter than req. 22, which only blocks the name.
- [x] 3.0 Answers
  - [x] 3.1 `createCustomBoard` takes `{ name?, source?, suggestionId?, pins? }`; the manual flow is unchanged. Done: a fourth, optional argument; "Montar quadro" calls it as before. The pins are created with the board.
  - [x] 3.2 `runBuildBoard` and `match-thread` keep suggestion pins and name only manual boards (D200). Tests for both. Done: `matchThreads` leaves out threads with a `suggestion` pin on that board, so neither job re-scores them; the build job's window clean-up and match-thread's unpin skip them too. Naming needs `source = MANUAL`. One test each.
  - [x] 3.3 `acceptSuggestion` (req. 19: board, pins with score 1 and `promptVersion = "suggestion"`, `build-board` queued, suggestion ACCEPTED with `answeredAt` and `boardId`, in one transaction before the enqueue), `dismissSuggestion` (req. 21), `undoSuggestion` (req. 20, D201). Only the owner's PENDING suggestions can be answered. Done: in `src/server/boards/answer-suggestion.ts`. "Criar" and "Desfazer" run in one transaction that re-checks the status, so a double click answers once; the build job is queued after the commit. "Desfazer" uses `deleteBoard`, keeps `answeredAt` from "Criar" and sets `undoneAt`.
  - [x] 3.4 The three server actions in `src/app/(app)/quadro/suggest-actions.ts`, ids checked with `z.uuid()`. DB tests for the whole answer flow, including undo counting as dismissed and the 10-minute window. Done: "Criar" and "Desfazer" call `refresh()` from `next/cache` (the documented way for a server action to update the page) instead of `router.refresh()` in the panel, so the new board shows in "Meus quadros" at once (D218). 5 DB tests: the whole "Criar", owner and once-only checks, "Agora não" without undo, "Desfazer" (the board goes, threads stay, it counts as dismissed) and the 10-minute window.
- [x] 4.0 UI
  - [x] 4.1 `MagicWand` and the button under "Meus quadros" (req. 1), shown only with `canSuggest` (D199): a `<button>` with `aria-expanded` and `aria-controls` on `/quadro`, a link to `/quadro?sugerir=1` elsewhere (req. 2–3). Done: `MagicWand` is in `src/components/icons.tsx` with the other icons (a `components/icons/` folder next to `icons.tsx` would make the import path ambiguous). The button is `SuggestBoards` in `src/components/suggestions/`; the sidebar shows it with `canSuggest` from `loadSidebar`. On `/quadro` itself it's the `<button>`; on every other page (including Ignorados, conversations and the prerendered fallback) it's the link. A space between the label and the IA tag makes screen readers say "Sugerir quadros IA".
  - [x] 4.2 The panel and its states (req. 5–9): loading, cards, empty, too few, no theme, error with "Tentar de novo", limit; the footer; `aria-live="polite"`; "Criar" and "Agora não" never wrap at 280 px. Done: every state, the footer, `aria-live="polite"` on the panel (kept in the page with `hidden` while closed, so `aria-controls` always points somewhere). Texts at 12 px (`text-body-xss`), as noted under the design differences; the tag and footer use the PRD's 11 px and #595959, which have no token. One extra message, for an answer that fails: "Não deu para responder agora. Tente de novo."
  - [x] 4.3 Requesting and polling: the server action, then `GET` every 1.5 s for at most 30 s (req. 16–17); polling stops when the panel closes; `seen` is sent for the cards rendered (req. 23); `?sugerir=1` handling (D212). Done: polling stops when the panel closes or unmounts (each request gets a number; a newer one or closing makes it stale).
  - [x] 4.4 Answering in the panel: "Criar" (D218, the toast with "Desfazer", D201), "Agora não", focus moves to the next card's "Criar" or back to the button (req. 11); Esc does nothing. Done: focus moves in a layout effect, so it never rests on the page. While an answer is pending the card's buttons are `aria-disabled`, not `disabled`, which would drop focus.
  - [x] 4.5 `lastOpenedAt` on the board page (req. 32, D213). Done: `recordBoardOpened` in `src/server/queries/custom-board.ts`, called with `after()` from `getCustomBoard`. DB test: once an hour, owner only.
  - [x] 4.6 UI tests: every state, the labels, focus moves, the link outside `/quadro`, hidden without an AI connection, axe on the sidebar with the panel open. Done: 16 panel tests (`SuggestBoards.test.tsx`, polling with fake timers) and 5 sidebar tests, both with axe and the panel open.
  - [x] 4.7 The demo simulation (D211): `src/demo/suggestions.ts`, `DemoState.suggestions` (old saved states still load), the button in the demo sidebar, Criar with Desfazer, Agora não, the empty state after three answers, and "Restaurar demo" clearing it. Demo tests for the whole flow. Done: `src/demo/suggestions.ts`: Northwind (3 post-its), Fischer Design and Acme (2 each), by the seed's thread ids, through `checkSuggestions`, after 1.5 s. One batch per visit; later requests show what's left. `demoCreateBoard` takes a name and pins like the server, and the simulated build keeps them (`confirmedPins`). 7 unit tests and 3 DemoApp tests, including a save from before suggestions.
- [x] 5.0 Stats for nerds
  - [x] 5.1 Cohort math in `src/lib/board-suggestions.ts` (req. 27): aceitas, dispensadas, sem resposta, respondidas; the rates with one decimal and "—"; unit tests that the three groups add up and that undo counts as dispensada. Done: `suggestionAnswer`, `summarizeSuggestions` and `countSuggestions` (the demo's) in `src/lib/board-suggestions.ts`; the rates use `formatPercent` in the section. 3 unit tests.
  - [x] 5.2 `suggestionTotals` (one grouped query) and `recentSuggestions` (the last 5 shown) in `src/server/queries/stats.ts`; `StatsOverview.suggestions`. DB tests with the user's time zone. Done: `suggestionTotals` counts with `FILTER` over `board_suggestions` left-joined to `custom_boards` for "Ainda em uso" (board deleted → `board_id` null → not in use). `recentSuggestions` gives the local day, the reason (req. 15) and the answer. 2 DB tests: the São Paulo day boundary, never-shown rows, another user's rows, a deleted board.
  - [x] 5.3 `SuggestionsSection` after "Acerto da triagem" (req. 26): the four `StatTile`s (req. 28), the "Sugestões mais recentes" table with the chips (req. 29, D215), the empty state with "Sugerir agora" (req. 30), and the bullet before "Com e sem Pinbox" (req. 31). Done: `src/components/stats/SuggestionsSection.tsx`. "Sugestões mais recentes" is the table's caption, as in the design. The empty state applies when no suggestion was ever shown (the table ignores the period, so a period with none still shows zeros and the table). 6 UI tests, including axe.
  - [x] 5.4 The demo's section from the visitor's answers plus the older made-up ones (D211); UI tests and axe on the Visão geral tab. Done: `demoSuggestionStats` in `src/demo/views.ts`: "Viagem a Lisboa" (accepted, 5 days ago, its board gone) and "Contratação de designer" (Agora não, 6 days ago), plus the visitor's shown cards. The demo doesn't record visits, so a demo board counts as in use while it exists and is under 7 days old. 2 unit tests and 1 DemoApp test.
- [x] 6.0 Admin → Indicadores
  - [x] 6.1 `src/server/admin/suggestions.ts` (req. 33–37, D191, D216): one query for the cohort totals and distinct users, one for "Ainda em uso após 14 dias", one per position; `minGroup` for tiles and bars. Counts and ids only (D192, D209). The Usuários drawer stays unchanged (req. 37). Done: `loadSuggestions` runs three queries (cohort totals with distinct users, the 14-day in-use check with `EXISTS` over pins and OPEN notes, one grouped by position). It returns `Guarded` tiles and bars. It reads only statuses, positions, timestamps and ids; the privacy guard passes with the file's stricter list. 5 DB tests: the min group, staff left out, cohort edges, D191 cases, positions.
  - [x] 6.2 `AdminMetrics.suggestions`, `SuggestionsBlock` before "Valor entregue": the four tiles ("oculto" with the usual tooltip when hidden) and `PositionBars` with the legend, the 2 px gap and the tooltip with both counts (req. 35). Done: `src/components/admin/SuggestionsBlock.tsx` (`SuggestionsBlock`, `PositionBars`). `Tile` now takes a node as its value, for "oculto" with the tooltip. Details in D219.
  - [x] 6.3 Demo numbers in `demoMetrics`; tests: the min-group rules, staff left out, the "—" for no 14-day-old board, the privacy test with the marker (D209), axe on Indicadores. Done: `demoMetrics` uses the design's sample shape scaled to the period: "—" for 7 dias (no 14-day-old board) and a hidden 3rd bar in 7 dias. Tests: 5 UI tests (including axe with hidden tiles), 1 demo test, and the privacy DB test now seeds a suggestion with the marker in its name, goal and reason, plus its board.
- [ ] 7.0 Checks
  - [x] 7.1 The full run: prettier, typecheck, lint, unit, ui, db, `pnpm build`, `pnpm check:fonts`. Done: prettier clean on the tracked files (only the uncommitted KICKOFF notes and three files that are CRLF in the working tree but LF in git are flagged); typecheck and lint clean; unit + ui 1833 pass, db 436 pass; `pnpm build` exit 0; `check:fonts` passes. After the browser fixes below: typecheck, lint and the 329 affected tests pass again.
  - [ ] 7.2 A manual pass in the browser at 1440 and 320 px: the panel on `/quadro`, the link from another page, Criar, Desfazer, Agora não, Stats and Indicadores, in the app and in the demo (`/demo/quadro`). With my own account, counts only, no screenshots of real mail. The `BOARD_SUGGEST` call is checked in `LlmCall` (counts and timings only). Partly done: the demo at 1440 and 320 px (panel, the link elsewhere, Criar with focus moving on, Desfazer with focus back on the button, Agora não, Stats and Indicadores). Fixed on the way: the thin sidebar scrollbar ("Sugerir quadros" wrapped at 280 px), and a hidden position bar that was invisible on white. Signed out, `/api/board-suggestions` and `/seen` returned 500 on the dev server: `suggest.ts` read `jobs.suggestBoards.name` while the module loaded. The lookup is now lazy, and both answer 401. Most likely a stale dev compile; `pnpm build` is fine. Two overflows at 320 px are older and not touched here: the board's search box and the admin North Star block. **Waiting for the owner:** the pass with a real account and the `BOARD_SUGGEST` row in `LlmCall`, since the browser pane isn't signed in.
  - [x] 7.3 axe on `/quadro` (panel open), `/stats` and `/admin` in the browser. Done: axe-core in the browser: 0 violations on `/demo/quadro` (panel open), `/demo/stats` and `/demo/admin`. Two findings fixed: "Agora não"'s label (D220) and the "Sugestões mais recentes" scroll box, which is now focusable (`role="region"`, `tabIndex=0`).
  - [x] 7.4 `design-changes.md` section 13 (not committed), and the PR description. Done: `design-changes.md` section 13 (not committed); the PR description is ready.
