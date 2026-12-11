# Tasks: Pinbox v2

Source: [`0002-prd-pinbox-v2.md`](0002-prd-pinbox-v2.md) · Builds on [`tasks-0001-prd-pinbox-mvp.md`](tasks-0001-prd-pinbox-mvp.md) (D1–D27 still apply unless changed below) · Same stack as the MVP.

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (AGENTS.md).

Hard rules: only Gmail **read** endpoints (the existing guard test keeps passing); **no Google Calendar API calls** and no new OAuth scopes (a new guard test, 1.1); never log or store email bodies, prompts, AI responses, tokens or API keys (`LlmCall` holds counts and timings only); no secrets in commits.

## Relevant Files

### Database

- `prisma/schema.prisma`: `Note.threadChars`, `Note.cardChars`, `NoteStatus.REJECTED`; `FeedbackKind` `REJECTED`/`REOPENED`/`NOT_AN_EVENT`, `FeedbackEvent.reasons`, `FeedbackEvent.calendarEventId`; new `CalendarEvent`, `LlmCall`; `Settings.readWindowDays`.
- `prisma/migrations/2026121…_v2_*`: hand-written migrations, as in 0001.
- `prisma/seed-data.ts`, `prisma/seed.ts`: made-up v2 data (characters, resolved and rejected notes, events, LLM calls).
- `scripts/backfill-note-chars.ts` (+ test): the one-time backfill (`pnpm notes:backfill-chars`).
- `src/server/account/delete-data.ts`: also deletes calendar events and LLM calls (D1).
- `tests/guards/calendar-api.test.ts`: fails on any Google Calendar API call or scope.
- `tests/guards/schema.test.ts`: allows the new short LLM-output columns, still no body or prompt columns.

### LLM and analysis

- `src/server/llm/gateway.ts` (+ test): records one `LlmCall` per provider request.
- `src/server/llm/call-log.ts` (+ test): writes `LlmCall` rows; estimates tokens as characters ÷ 3 when the provider gives none.
- `src/server/analysis/window.ts`: the analysis cutoff from `Settings.readWindowDays` (replaces the D25 constant).
- `src/server/analysis/process-thread.ts`: stores `threadChars`/`cardChars`, keeps REJECTED notes rejected, writes calendar events.
- `src/server/analysis/thread-analysis.ts`, `prompts/classify-thread.v2.md`: the `events` output (v1 stays).
- `src/server/calendar/events.ts` (+ test): normalizes extracted events and deadline events; upsert and cleanup.
- `src/server/calendar/ics.ts` (+ test): RFC 5545 output with folding, escaping and `VTIMEZONE`.

### Shared logic

- `src/lib/time-saved.ts` (+ test): `READING_CPM`, `TRIAGE_SECONDS`, the one pure calculation, and its formatting.
- `src/lib/read-window.ts` (+ test): the allowed values, `?dias=` parsing, labels.
- `src/lib/charts.ts` (+ test): bar-axis maximum, pie label placement, matrix shading.
- `src/lib/agenda.ts` (+ test): week ranges in the user's time zone, hour range, overlap columns, list groups, relative dates.

### Screens and components

- `src/components/ui/Tooltip.tsx`, `SegmentedControl.tsx`, `Toast.tsx` (top position, 6 s, hourglass variant), `Dialog.tsx` (+ tests).
- `src/components/board/Note.tsx`, `BoardScreen.tsx`, `RejectDialog.tsx`, `ReadWindowSwitch.tsx` (+ tests).
- `src/components/settings/ScheduleSection.tsx`: the "Ler e-mails dos últimos" control.
- `src/app/(app)/stats/page.tsx`, `src/components/stats/*` (+ tests), `src/server/queries/stats.ts`.
- `src/app/(app)/agenda/page.tsx`, `src/app/(app)/agenda/[id]/ics/route.ts`, `src/components/agenda/*` (+ tests), `src/server/queries/agenda.ts`.
- `src/components/sidebar/SidebarView.tsx`: 280 px, Stats button with tooltip, Agenda link.
- `src/lib/copy.ts`: page titles and shared copy.

## Decisions (Open Questions, design gaps and changes to D1–D27)

Each one is the simplest reasonable option. Change any of them before we reach the task that uses it.

### Open Questions in the PRD

| #   | Question | Decision |
| --- | --- | --- |
| D28 | Default reading window (OQ 1) | **7 days**, as the PRD says (keeps the current cost on slow local models). New and existing users get 7; the design's "Últimos 30 dias" is only the example state. |
| D29 | Where rejected notes go (OQ 2) | Only in Stats › Rejeitados, as the PRD says. Not in Ignorados, so "Deveria estar no quadro" isn't offered for them. The 10-minute "DESFAZER" is the way back. |
| D30 | Reading speed (OQ 3) | Keep `READING_CPM = 1166`, one constant, not a user setting. The "Como a gente calcula" card already says where it comes from. |
| D31 | How long Resolvidos lasts (OQ 4) | While the note's last message is inside the active reading window; no extra limit. The lifecycle (D21) only touches OPEN notes, as today. |
| D32 | Agenda hours (OQ 5) | 08:00–18:00, widened to the full hours that fit that week's events, as the PRD says. No scrolling over the whole day. |
| D33 | Past events in Lista (OQ 6) | From the start of today (so today's earlier events stay) to 60 days ahead. Nothing from before today. |
| D34 | Rejections as prompt examples (OQ 7) | Out of scope (PRD §5). Nothing in v2 reads rejections back into prompts. |

### Gaps the PRD leaves open

| #   | Question | Decision |
| --- | --- | --- |
| D35 | Backfill of `threadChars` (req. 57) | Email text is never stored (0001 req. 4, and `tests/guards/schema.test.ts` forbids body columns), so there is nothing to backfill from. The script leaves `threadChars = 0` for existing notes (they count 0 minutes) and recomputes `cardChars` for all. No Gmail re-fetch. With a 7-day window, measured data replaces them within a week. |
| D36 | Snackbar for a note with `threadChars = 0` (old or fallback notes) | Line 1 is "Resolvido! Movido para Resolvidos." with no time and no second line. Never "Você economizou 0 s". |
| D37 | Which window applies where (req. 7–8) | The board's `?dias=` only changes the board and its daily-summary counts, for that URL. Contacts, custom boards and Ignorados use the saved `readWindowDays`. No cookie or session storage: leaving the board drops `?dias=`. |
| D38 | Board window wider than the analysis window | When `?dias=` is above the saved value, a one-line note under the switch: "A IA só lê os últimos N dias. Mude o padrão para ver mais." with a link to the setting. Threads outside the saved window stay PENDING (they are not analyzed just because of the quick switch). |
| D39 | Narrowing the window | Nothing is deleted. Queued analyses check the window when they run and skip threads that left it (they stay PENDING), so narrowing also saves cost. |
| D40 | Contacts and the window (req. 8) | A contact appears if at least one of their threads has its last message inside the window. "Conversas", the open topic and the status are computed from those threads only; "Último e-mail" stays the contact's real last email. Exception: "Sem contato" contacts stay listed (no thread can be in the window, since their last email is over 30 days old, and showing them is their point). |
| D41 | Keeping a note rejected (req. 16) | Re-analysis never changes the status of a REJECTED note (same idea as the `NOT_IMPORTANT` override). The note's text and category still update, so the Agenda and Stats stay current. D13 switches don't touch REJECTED notes either. |
| D42 | Which category Stats uses | Time saved, "Viraram post-it" and the pie use `llmCategory` (what the AI decided), not the display category that D13 switches can change. The matrix uses the category saved on the rejection event, as the PRD says. |
| D43 | Period for the Rejeitados tab (req. 21) | Rejections are counted by **when the user rejected** (the event's date), in the user's time zone. A rejection event can outlive its note (a deleted thread sets `threadId` to null), so the note's creation date isn't always known. Rates still divide by post-its created in the period. |
| D44 | What one `LlmCall` row is (req. 55) | One row per provider request, so the retry after an invalid answer is its own row (`ok = false` for failures, tokens 0 when unknown). "Tempo médio por conversa" = total latency of `classify` calls ÷ distinct threads in the period. `pnpm eval` records nothing (no user). |
| D45 | Top snackbar scope (req. 14) | The shared `Toast` moves to the top center for every screen (board, Settings "Salvo", Agenda), so there is one style. Only the resolve snackbar has the hourglass and two lines. All auto-close after 6 s, paused on hover or focus. |
| D46 | Removing "Não é importante" (req. 17) | The "⋯" menu goes from notes everywhere, custom boards included. Resolve and reject buttons appear wherever a note card appears with feedback today. |
| D47 | Event times and time zones (req. 41) | The prompt gets each message's date-time in the user's time zone. The AI returns local date-times without offset; Pinbox converts them with `Settings.timeZone` and stores UTC. All-day events store the date at 00:00 UTC with `allDay = true`. A start the model can't place (unparseable) drops that event, not the whole answer. |
| D48 | Events of skipped threads (req. 44) | Never created. If a re-analysis makes a thread skipped, its non-hidden events are deleted. A D13 switch that moves a note to Skipped doesn't delete events; the event keeps the colour of `llmCategory`. |
| D49 | Agenda and the reading window | The Agenda isn't filtered by the reading window: it shows dates from the emails, which are mostly in the future. |
| D50 | `.ics` time zone (req. 50) | `DTSTART;TZID=<Settings.timeZone>` with a minimal `VTIMEZONE` holding one `STANDARD` block with the zone's UTC offset at the event's time (from `Intl`). Correct for Brazil's zones (no DST since 2019). The route is `GET /agenda/<eventId>/ics`, only for the event's owner. |
| D51 | Stats cache (Tech. §7) | Per user and period for 60 seconds, with the Next.js cache API this version provides (read its guide in 6.2). The page isn't static: it reads the session. |
| D52 | URL state | Board: `/quadro?filtro=resolvidos&dias=3`. Stats: `/stats?periodo=30&aba=rejeitados` (`periodo` = `7`, `30` or `tudo`; 7 and `visao-geral` are the plain URL). Agenda: `/agenda?semana=2026-12-07&vista=lista&evento=<id>`. |
| D53 | Matrix text color (req. 38) | The PRD's "white text above 0.45" puts white on gray at about 3.4:1 for cells from 0.46 to 0.53, below the 4.5:1 in §6. Each cell takes white or black, whichever contrasts more with it; that switches at about 0.54, where both pass. The opacity formula is unchanged. |

### Changes to D1–D27

| #   | What v2 changes |
| --- | --- |
| D1  | **Extended:** "Desconectar Gmail" also deletes `CalendarEvent` and `LlmCall` rows. |
| D3  | **Replaced** (PRD 4.3): no "⋯" menu. The card itself opens the summary; check and thumbs-down buttons sit in the footer. |
| D7  | **Changed:** Ignorados shows only threads inside the saved reading window (D37). |
| D13 | **Narrowed:** switches don't move REJECTED notes (D41). |
| D21 | **Wording:** "they leave with Concluído" becomes "with Resolvido"; resolved notes now show in Resolvidos (D31). |
| D23 | **Extended:** a sixth filter `resolvidos`; "Todas" still counts open notes only; search also works in Resolvidos; `?dias=` combines with `?filtro=`. |
| D24 | **Changed:** the two live counts only count notes inside the active window. |
| D25 | **Replaced** (PRD req. 9): the analysis window is `Settings.readWindowDays` (default 7, D28), not a constant. Widening it queues the now-eligible PENDING threads. |
| D26 | **Changed:** contacts are computed over threads inside the saved window (D40). |
| D27 | **Unchanged for matching** (still notes from the last 30 days); the custom board **page** shows only pins inside the saved window. |

## Tasks

Order differs from the kickoff's suggestion in one place: the time-saved calculation (4.0) comes before the board cards (5.0), because the resolve snackbar needs it.

- [x] 1.0 Schema, migrations, backfill and the Calendar guard
  - [x] 1.1 `tests/guards/calendar-api.test.ts`: fails if any source file calls a Google Calendar host or path (`calendar.googleapis.com`, `googleapis.com/calendar`, `calendar/v3`), imports a Calendar client, or asks for a `calendar` scope. Prove it catches each with fixtures, like the Gmail guard.
    - Done: `tests/guards/calendar-api.test.ts` parses every file in `src/` and `worker/` (TypeScript AST, like the Gmail guard) and fails on a Calendar API host or path, a `googleapis.com/auth/calendar*` scope, a `calendar.events.*`-style or `google.calendar()` client call, or an import or `package.json` dependency on `googleapis`, `@googleapis/calendar` or similar. It also checks that sign-in still asks for exactly the four 0001 scopes. Self-test: 13 forms it must flag and 6 it must allow (the `/agenda` routes, the `text/calendar` content type, iCalendar text, local names like `calendarEvent`, copy that mentions Google Calendar). Tests may name Calendar addresses as fixtures but not import a client. The file walker both guards use moved to `tests/guards/source-files.ts`.
    - Relevant files: `tests/guards/calendar-api.test.ts`, `tests/guards/source-files.ts`, `tests/guards/gmail-readonly.test.ts`.
  - [x] 1.2 Note changes: `threadChars Int @default(0)`, `cardChars Int @default(0)`, `NoteStatus.REJECTED`. Migration. Update every `switch`/`Record` over `NoteStatus` and the queries that list notes so REJECTED never shows (board, Ignorados, custom boards, contacts, daily summary).
    - Done: migration `20261211120000_v2_note_chars_rejected` adds `notes.thread_chars` and `notes.card_chars` (integers, default 0, counts only) and `REJECTED` to `NoteStatus`; applied with no drift. Every list already showed OPEN notes only (board, Ignorados and its counts, contacts, daily summary, custom board pages, lifecycle), so REJECTED stays out of them with no change. Three places did need one: re-analysis keeps a REJECTED note rejected even after a new message (`statusAfterAnalysis`, D41), Settings switches skip REJECTED notes (D13), and custom-board matching doesn't pin them. The conversation page still opens a rejected note, for the links in Stats › Rejeitados (7.3).
    - Tests: `tests/db/rejected-notes.db.test.ts` (defaults, and the board, Ignorados, contacts and matching leave REJECTED out), plus cases in `board-category.test.ts` and `apply-switches.db.test.ts`.
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261211120000_v2_note_chars_rejected/migration.sql`, `src/server/analysis/board-category.ts`, `src/server/notes/apply-switches.ts`, `src/server/boards/match.ts`.
  - [x] 1.3 FeedbackEvent changes: kinds `REJECTED`, `REOPENED`, `NOT_AN_EVENT`; `reasons RejectReason[]` (new enum); `calendarEventId` (FK, `SetNull`). Migration.
    - Done: migration `20261211130000_v2_feedback_kinds_reasons` adds the kinds `REJECTED`, `REOPENED` and `NOT_AN_EVENT`, the enum `RejectReason` (`WRONG_CATEGORY`, `BAD_SUMMARY`, `OUT_OF_PERIOD`) and `feedback_events.reasons` (array, default empty). A database check makes a `REJECTED` event need at least one reason and every other kind have none, so Stats never meets a reasonless new rejection (only the legacy `NOT_IMPORTANT` events have none, req. 17). Applied with no drift. No code listed the kinds exhaustively, so nothing else changed.
    - Changed from the plan: `calendarEventId` moves to 1.4, since its foreign key needs the `calendar_events` table.
    - Tests: `tests/db/feedback-events.db.test.ts` (each kind stores, the check refuses a rejection without a reason and reasons on other kinds).
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261211130000_v2_feedback_kinds_reasons/migration.sql`, `tests/db/feedback-events.db.test.ts`.
  - [x] 1.4 `CalendarEvent` (req. 43) with `CalendarEventStatus` (`CONFIRMED`, `PROPOSED`, `AWAITING_REPLY`, `DEADLINE`), unique (`threadId`, `start`, `title`), index (`userId`, `start`), cascade from user and thread. `FeedbackEvent.calendarEventId` (FK, `SetNull`), moved here from 1.3. `LlmCall` (req. 55) with `LlmCallPurpose`, index (`userId`, `createdAt`). Migration. Update the schema guard test.
    - Done: migration `20261211140000_v2_calendar_events_llm_calls` (generated with `prisma migrate diff` against the database, plus two checks): `calendar_events` with `CalendarEventStatus`, unique (`thread_id`, `start`, `title`), index (`user_id`, `start`), cascading from user, thread and note, and `end >= start`; `feedback_events.calendar_event_id` (`SET NULL`); `llm_calls` with `LlmCallPurpose` (`CLASSIFY`, `DAILY_SUMMARY`, `BOARD_NAME`, `BOARD_RELEVANCE`, `TEST`), index (`user_id`, `created_at`), thread `SET NULL` (totals survive a deleted thread), counts never negative. Applied with no drift.
    - Schema guard: token counts are allowed by name; a new check forbids any column that could hold a prompt or an AI response, and `LlmCall`'s field list is pinned, so adding a text column to it fails a test.
    - Tests: `tests/db/v2-tables.db.test.ts` (defaults, unique key, end check, cascade and `SET NULL`, negative counts), `tests/guards/schema.test.ts`.
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261211140000_v2_calendar_events_llm_calls/migration.sql`, `tests/db/v2-tables.db.test.ts`, `tests/guards/schema.test.ts`.
  - [x] 1.5 `Settings.readWindowDays Int @default(7)` with a database check (30, 15, 7, 3, 1). Add it to `settingsPatchSchema`, `SettingsView` and `DEFAULT_SETTINGS`.
    - Done: migration `20261211150000_v2_settings_read_window` adds `settings.read_window_days` (default 7, D28) with a database check for 30, 15, 7, 3 or 1. `src/lib/read-window.ts` holds the allowed values and the default (3.1 adds the labels and `?dias=` parsing); `settingsPatchSchema`, `SettingsView` and `DEFAULT_SETTINGS` include it, so autosave already accepts it.
    - Tests: `src/lib/settings.test.ts` (allowed and refused values), `tests/db/settings.db.test.ts` (default, save, database check).
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261211150000_v2_settings_read_window/migration.sql`, `src/lib/read-window.ts`, `src/lib/settings.ts`, `src/server/queries/settings.ts`.
  - [x] 1.6 Disconnect deletes calendar events and LLM calls (D1); extend `disconnect.db.test.ts`.
    - Done: `deleteEmailData` also deletes the user's calendar events and LLM calls, in the same transaction, and reports both counts. LLM calls need their own delete: a deleted thread only clears their `threadId`, and daily-summary calls have none.
    - Tests: `tests/db/disconnect.db.test.ts` now seeds an event and two LLM calls (one with a thread, one without) and checks all are gone, other users' are kept, and the counts.
    - Relevant files: `src/server/account/delete-data.ts`, `tests/db/disconnect.db.test.ts`.
  - [x] 1.7 `scripts/backfill-note-chars.ts` and `pnpm notes:backfill-chars`: recompute `cardChars` for every note, leave `threadChars` at 0 (D35). Idempotent; prints counts only. Test against `pinbox_test`.
    - Done: `pnpm notes:backfill-chars` (`scripts/backfill-note-chars.ts` → `src/server/notes/backfill-chars.ts`) recomputes `cardChars` for every note in one SQL statement and leaves `threadChars` at 0 where unknown (D35). Idempotent: it only touches rows whose count differs. Prints two counts. `src/server/notes/chars.ts` has the shared count (`charCount`, `cardChars`): Unicode code points, the same as Postgres `char_length`, so the script and process-thread (4.2) agree.
    - Ran on the local database: 129 notes updated, then 0 on a second run; 129 notes have no conversation length.
    - Tests: `src/server/notes/chars.test.ts`, `tests/db/backfill-chars.db.test.ts`.
    - Relevant files: `scripts/backfill-note-chars.ts`, `src/server/notes/backfill-chars.ts`, `src/server/notes/chars.ts`, `package.json`.
  - [x] 1.8 Seed: made-up `threadChars`/`cardChars`, resolved and rejected notes with reasons, a legacy `NOT_IMPORTANT` event, calendar events across this week and next, and `LlmCall` rows, so every new screen has data.
    - Done: the demo account now has data for every v2 screen. Each note has `threadChars` (1,650 characters per message; 0 for the failed note) and `cardChars`, and is created two minutes after its last message so Stats can group by day. Added: four REJECTED notes whose reasons cover all three options, a legacy `NOT_IMPORTANT` note and event, 14 resolved or expired notes and 10 newsletters spread over 8–27 days ago (bars on most days of "Últimos 30 dias"), calendar events (an interview and a call that overlap on Thursday, an all-day launch, an event on a resolved note, and a deadline event for every due date), and one `LlmCall` per analysis (two failed for the gray note) plus daily-summary and board calls. The custom board's "Sem contato" person (Carlos) still has no threads.
    - Re-seeded locally with `pnpm db:seed` (made-up data only).
    - Tests: `prisma/seed-data.test.ts` (reasons, measured conversations, spread over the month, Agenda cases) and `tests/db/seed.db.test.ts` (counts in the database, `cardChars` matches the card, a deadline event per due date).
    - Relevant files: `prisma/seed-data.ts`, `prisma/seed.ts`, `prisma/seed-data.test.ts`, `tests/db/seed.db.test.ts`.

- [x] 2.0 LLM gateway: an `LlmCall` row for every call
  - [x] 2.1 `src/server/llm/call-log.ts`: `recordLlmCall(db, row)`; token estimate (characters ÷ 3) when the provider returns none; never takes a prompt or response. The gateway gets an optional `record` context `{ userId, threadId?, purpose }` and writes one row per provider request, with latency and `ok` (D44). A failing write is logged and never fails the call.
    - Done: `src/server/llm/call-log.ts` (`llmCallRecorder`, `estimateTokens`, the row type: no prompt or answer field exists). `generateJson` takes an optional `record` context and writes one row per provider request: the provider's token counts or characters ÷ 3, latency, and `ok` (false for an invalid answer, false with 0 tokens when the provider failed). A failed write is logged ("llm call not recorded") and the call goes on. Only the gateway's default setup has a recorder, so tests and the eval, which pass their own, record nothing unless they ask.
    - Tests: `src/server/llm/gateway.test.ts` (one row with the provider's counts; one per attempt; estimates; provider failure; no context, no row; nothing of the prompt or answer stored; a failed write doesn't fail the call).
    - Relevant files: `src/server/llm/call-log.ts`, `src/server/llm/gateway.ts`, `src/server/llm/gateway.test.ts`.
  - [x] 2.2 Pass the context from every caller: `process-thread` (`classify`), daily summary (`daily_summary`), board naming (`board_name`), build and match scoring (`board_relevance`) and the connection test (`test`). Tests: one row per attempt, retries counted, estimates used, nothing but counts stored.
    - Done: `generateForUser` now requires a `purpose` (and takes an optional `threadId`), so the compiler finds every caller: process-thread (`CLASSIFY`, with the thread), the daily summary, board naming and relevance scoring. The connection test records `TEST` for the signed-in user, whether it passes or fails.
    - Tests: `tests/db/llm-health.db.test.ts` (the connection test and a job's call land in `llm_calls` with their purpose and thread; the row survives its thread).
    - Relevant files: `src/server/llm/user-llm.ts`, `src/server/llm/connection.ts`, `src/server/analysis/process-thread.ts`, `src/server/analysis/daily-summary.ts`, `src/server/boards/build.ts`, `src/server/boards/match.ts`, `tests/db/llm-health.db.test.ts`.

- [x] 3.0 Reading window
  - [x] 3.1 `src/lib/read-window.ts` (values, labels, `?dias=` parsing). `window.ts` takes the user's `readWindowDays` (D25 replaced); `analyze-pending` and the process-thread job check it when they run (D39).
    - Done: `src/lib/read-window.ts` gained the labels ("Últimos 30 dias" … "Último dia", "30 dias" … "1 dia"), the help text, `?dias=` parsing (only an exact allowed value, else null) and `readWindowStart`. `src/server/analysis/window.ts` now reads `Settings.readWindowDays` (`savedReadWindowDays`) instead of the D25 constant; `queuePendingThreads`, the process-thread job and the board's "Lendo N conversas…" count all use it. process-thread checks the window when it runs, so narrowing it stops queued work (D39).
    - Tests: `src/lib/read-window.test.ts`; `tests/db/analyze-pending.db.test.ts` (30 days queues older threads, 1 day only today's); `tests/db/process-thread.db.test.ts` (a queued thread outside a narrowed window waits).
    - Relevant files: `src/lib/read-window.ts`, `src/server/analysis/window.ts`, `src/server/analysis/analyze-pending.ts`, `src/server/analysis/process-thread.ts`, `src/server/queries/board.ts`.
  - [x] 3.2 Widening the window queues the now-eligible PENDING threads (from `updateSettings`, like `rescheduleUser`). DB test: 7 → 30 queues the 8–30-day threads; 30 → 7 queues nothing.
    - Done: `updateSettings` reads the old window before saving and returns `widenedWindow`; the Settings action then queues the `analyzePending` job, which queues the now-eligible PENDING threads (newest first, one job per thread). Narrowing queues nothing.
    - Tests: `tests/db/settings.db.test.ts` (7 → 30 and 3 → 15 report it; unchanged, narrower or other fields don't); which threads get queued is covered by `analyze-pending.db.test.ts` (3.1).
    - Relevant files: `src/server/settings/update.ts`, `src/app/(app)/configuracoes/actions.ts`.
  - [x] 3.3 `SegmentedControl` UI primitive (`role="radiogroup"`, arrow keys, 44 px). Settings › Atualização e resumo: "Ler e-mails dos últimos" at the top, with the help text and autosave.
    - Done: `src/components/ui/SegmentedControl.tsx`: a radio group (`role="radiogroup"`, each option `role="radio"`), only the chosen option in the tab order, arrow keys move and choose (wrapping), Home and End; chosen option black/white, others `#F3F3F3`; 44 px tall; optional help text read with the group; size `s` for the board. Settings › Atualização e resumo starts with "Ler e-mails dos últimos" (the five options, the PRD's help text with the current value) and saves on change like the rest, going back if the save fails. It sits in `#periodo-de-leitura` (`routes.settingsReadWindow`), the board's "Mudar o padrão" target.
    - Tests: `src/components/ui/SegmentedControl.test.tsx`, `src/components/settings/ScheduleSection.test.tsx` (options, saved value, help text, autosave, revert, axe).
    - Relevant files: `src/components/ui/SegmentedControl.tsx`, `src/components/settings/ScheduleSection.tsx`, `src/lib/routes.ts`, `src/app/(app)/configuracoes/page.tsx`.
  - [x] 3.4 Board: the compact switch below the header with `?dias=` and "Mudar o padrão"; the board query and the daily-summary counts use the active window (D24); the note from D38.
    - Done: `loadBoard` takes the requested window (`?dias=`, parsed by the page) and falls back to the saved one; the notes, the skipped counts (and so the daily-summary card's two numbers, D24) only count threads whose last message is inside it. The "Lendo N conversas…" count stays on the saved window, since that's what gets analysed. `ReadWindowSwitch` sits below the header: the compact control (`size="s"`), "Mudar o padrão" (`/configuracoes#periodo-de-leitura`) and, when it shows more days than the AI reads, "A IA só lê os últimos N dias. Para ver mais, mude o padrão." (D38; the link beside it is the way there). Choosing a window navigates to `boardUrl(filter, days)`; choosing the saved one drops `dias`. The filter keeps `dias` in the URL.
    - Checked in the browser with the demo account: `?dias=30` (Ignorados 23, the note shows), `?dias=1` (6 notes), and "Mudar o padrão" scrolls Settings to the control.
    - Tests: `tests/db/board.db.test.ts` (saved window, `?dias=`, saved 3; waiting count on the saved window), `src/components/board/BoardScreen.test.tsx` (control, link, navigation with the filter, the note, the filter keeping `dias`).
    - Relevant files: `src/server/queries/board.ts`, `src/components/board/ReadWindowSwitch.tsx`, `src/components/board/BoardScreen.tsx`, `src/lib/board.ts`, `src/app/(app)/quadro/page.tsx`.
  - [x] 3.5 Contacts (D40), custom board pages (D27) and Ignorados (D7) use the saved window.
    - Done: all three use the saved window (`savedReadWindowDays`), never `?dias=`. Ignorados (`loadSkipped`) lists only skipped threads inside it (D7). A custom board page shows only pins inside it; matching still reads 30 days (D27). Contacts (D40): only threads inside the window count for "Conversas", the open topic and the status; a contact with none isn't listed, except "Sem contato" ones (D40 updated to say so). "Último e-mail" stays the real last email.
    - Checked in the browser with the demo account: Contatos and Ignorados load; Ignorados shows 12 against 23 for the month.
    - Tests: `tests/db/contacts-query.db.test.ts` (7 days against 30: threads, status, hidden contact, "Sem contato" kept), `tests/db/skipped.db.test.ts`, `tests/db/board.db.test.ts` (custom board pins).
    - Relevant files: `src/server/queries/contacts.ts`, `src/server/queries/skipped.ts`, `src/server/queries/custom-board.ts`.

- [x] 4.0 Time saved: the calculation and the character counts
  - [x] 4.1 `src/lib/time-saved.ts`: `READING_CPM = 1166`, `TRIAGE_SECONDS = 6`; `savedMinutes(note)`; one `computeTimeSaved` over a period (total, per source, per day or week starting Monday, in the user's time zone); fallback notes count 0. Formatting: "45 s", "6 min 1 s", "4h 52min", "231 mil", "1,2 mi", pt-BR numbers. Unit tests for every rule in req. 31–35.
    - Done: `src/lib/time-saved.ts`: `READING_CPM = 1166`, `TRIAGE_SECONDS = 6`, `savedMinutes`, and `computeTimeSaved(notes, { from, to, timeZone, bucket })`, the one calculation for the snackbar and Stats: total, per source in the pie's fixed order, one bucket per local day or per week (Monday) with empty ones included, post-its, skipped and characters not read. Formatting: `formatSavedTime` ("45 s", "6 min 1 s", "6 min"), `formatSavedTotal` ("4h 52min"), `formatCompactCount` ("231 mil", "1,2 mi"), `formatChars` ("7.200"), and `resolvedSnackbar`, which drops the time for an unmeasured note (D36). `src/lib/local-day.ts` holds the day helpers (local day, add days, Monday of a week); `format.ts` now uses it.
    - Tests: `src/lib/time-saved.test.ts` (every rule in req. 31–35, local-day grouping across midnight UTC, weeks, empty periods, formats), `src/lib/local-day.test.ts`.
    - Relevant files: `src/lib/time-saved.ts`, `src/lib/local-day.ts`, `src/lib/format.ts`.
  - [x] 4.2 `process-thread` stores `threadChars` (cleaned text, before the D19 budget cut) and `cardChars` (title + summary + task) on every write of the note's text; the fallback note gets `cardChars` but 0 minutes. DB test.
    - Done: `cleanMessage` now also returns `fullChars`, the cleaned text's length before the per-message cap (D19); `processThread` sums it over the visible messages into `threadChars`, so neither cap nor thread budget changes it. `cardChars` uses `cardChars()` (title + summary + task). The fallback note stores `threadChars = 0` (req. 34) and the length of its own card. Notes analysed before v2 keep 0 until a new message re-analyses them (D35).
    - Tests: `tests/db/process-thread.db.test.ts` (a capped two-message thread: the full length is stored and the prompt is shorter; card length; fallback zero), `src/server/gmail/clean.test.ts` (`fullChars` before the cap).
    - Relevant files: `src/server/gmail/clean.ts`, `src/server/analysis/process-thread.ts`.

- [x] 5.0 Board cards
  - [x] 5.1 `Tooltip` UI primitive (hover and keyboard focus, black box, white 12 px text). Note card: the title is a stretched link to the conversation, hover shadow, 3 px focus outline; "Ler resumo" and the "⋯" menu removed (D3, D46); footer check and thumbs-down buttons (44 px, labels, tooltips, white or `#F3F3F3` background).
    - Done: `src/components/ui/Tooltip.tsx`: a black 12 px label above its control on hover and keyboard focus, linked by `aria-describedby`, staying while hovered and hidden by Esc (WCAG 1.4.13). `Note`: the title is a link to `/conversa/<id>` whose `::after` covers the card (no underline); the card is `relative`, its shadow grows on hover (`shadow-note-hover`, 0 20px 46px 16%) and it gets a 3 px black outline when the link has keyboard focus. "Ler resumo" and the "⋯" menu are gone everywhere (D46); the footer takes an `actions` slot above the link (`z-10`). The board passes the check ("Marcar como resolvido", tooltip "Resolvido") and thumbs-down ("Onde erramos?", `aria-haspopup="dialog"`) buttons, 44 px, white or gray-400 on Needs action (`noteButtonTone`). Custom boards had no menu, so they get no buttons; their cards are stretched links too.
    - Tests: `src/components/ui/Tooltip.test.tsx`, `src/components/board/Note.test.tsx`, `BoardScreen.test.tsx` (buttons, tooltip, tones, axe), `CustomBoardScreen.test.tsx`.
  - [x] 5.2 `Toast` moves to the top center: black, 12 px radius, "DESFAZER" in lime, 6 s auto-close paused on hover and focus, and the two-line hourglass variant (D45).
    - Done: `Toast` sits at the top center (`top-6`) for every screen (D45), black with a 12 px radius, the action in lime uppercase ("DESFAZER"), and closes after 6 s (`TOAST_DURATION_MS`), paused on hover and focus. New options: `detail` (a gray 14 px second line; the first turns bold) and `icon: "hourglass"` (the lime 40 px square).
    - Tests: `src/components/ui/overlays.test.tsx` (6 s, the top position, the two-line hourglass variant, axe).
  - [x] 5.3 Resolve: the check button calls `markDone`, updates the counts optimistically and shows the time-saved snackbar from `time-saved.ts` (D36); "DESFAZER" follows the 6.6 rules.
    - Done: the check calls `markDone`; the note moves to Resolvidos at once (local status per note, so every count updates) and the snackbar comes from `resolvedSnackbar` ("Resolvido! Você economizou 6 min 55 s…" and the characters line; one line for unmeasured notes, D36). "DESFAZER" calls `undoFeedback` (6.6 rules); a failed save or undo puts the note back and says so. Focus moves to the next card's check button, or the search field.
    - Checked in the browser with the demo account: resolve, the snackbar at the top, undo.
    - Tests: `BoardScreen.test.tsx` (time saved, D36, undo, failures, focus).
  - [x] 5.4 "Resolvidos · N" filter: resolved notes untilted at 85% opacity with "Reabrir" (status OPEN + `REOPENED` event), the empty state, optimistic counts.
    - Done: the main board loads OPEN and DONE notes inside the active window (`loadBoardNotes(…, withResolved)`), with `resolved`, `threadChars` and `cardChars` on `BoardNote`. "Resolvidos · N" is the sixth filter (`?filtro=resolvidos`); Todas and the categories count open notes only. Resolved cards are flat and at 85% opacity with "Reabrir" (`reopenNote`: status OPEN and a `REOPENED` event), and the empty state is the PRD's text. The summary card's "No seu quadro" counts open notes only.
    - Tests: `src/lib/board.test.ts`, `BoardScreen.test.tsx` (Resolvidos, Reabrir, empty state), `tests/db/board.db.test.ts`, `tests/db/feedback.db.test.ts` (reopen and its guards).
  - [x] 5.5 `RejectDialog` "Onde erramos?": the three checkbox rows (lime when checked), "Enviar" disabled until one is checked, focus to the first checkbox and back to the thumbs-down button, Esc through the dialog component.
    - Done: `src/components/board/RejectDialog.tsx` on the shared `Dialog` (native `<dialog>`: Esc, the backdrop, focus back to the thumbs-down button): the 34 px title, the text with the note's title in bold, the three reasons as full-width 48 px checkbox rows that turn lime when checked (`src/lib/reject.ts` holds the order and labels), "Cancelar" and "Enviar" (disabled until one is checked). Focus starts on the first checkbox; each opening starts unchecked.
    - Checked in the browser with the demo account.
    - Tests: `BoardScreen.test.tsx` (labels, focus, disabled Enviar, Cancelar, reset, axe).
  - [x] 5.6 Reject: status REJECTED, `FeedbackEvent` `REJECTED` with the category and `reasons`, re-analysis keeps it (D41), the snackbar with "DESFAZER" (10-minute undo deletes the event and restores the note). Remove `markNotImportant` from the UI (req. 17).
    - Done: "Enviar" calls `rejectBoardNote` (zod: 1–3 known reasons) → `rejectNote`: status REJECTED, `FeedbackEvent` REJECTED with the category and the reasons (deduplicated, in the dialog's order). The card leaves at once and the top snackbar says "Obrigado. O post-it saiu do quadro e foi para Rejeitados." with "DESFAZER": `undoFeedback` now also undoes REJECTED within 10 minutes (note back to OPEN, event deleted). Re-analysis keeps it rejected (D41, from 1.2). The "Não é importante" action and its server action are gone from the UI (req. 17); `markNotImportant` stays for undoing older clicks.
    - Checked in the browser with the demo account: reject, then undo; the database was as before.
    - Tests: `tests/db/feedback.db.test.ts` (reject, reasons, guards, undo, 10 minutes), `BoardScreen.test.tsx`.
    - Relevant files: `src/server/notes/feedback.ts`, `src/app/(app)/quadro/actions.ts`, `src/app/(app)/quadro/page.tsx`, `src/components/board/BoardScreen.tsx`.

- [x] 6.0 Stats for nerds: page and "Visão geral"
  - [x] 6.1 `/stats` page: title, subtitle, period control and tabs in the URL (D52), loading state, `pageTitle` entry (guard test from 10.6 of 0001).
    - Done: `/stats` (`src/app/(app)/stats/page.tsx`) with the title, subtitle, "Período" segmented control (7 dias, 30 dias, Desde o início) and the `role="tablist"` tabs (Visão geral, Rejeitados; arrow keys, Home and End). Both are in the URL as D52 says (`/stats?periodo=30&aba=rejeitados`; the defaults stay out). The period reloads the data with `router.push`; the tab switches at once and rewrites the URL, since both tabs' data are already loaded. Suspense shows "Carregando seus números…" with the title. `pageTitle.stats` is the `<title>` (the 0001 metadata guard covers the new page).
    - Tests: `src/lib/stats.test.ts` (URL parsing and writing, ranges), `src/components/stats/StatsScreen.test.tsx`.
    - Relevant files: `src/app/(app)/stats/page.tsx`, `src/components/stats/StatsScreen.tsx`, `src/lib/stats.ts`, `src/lib/copy.ts`.
  - [x] 6.2 `src/server/queries/stats.ts`: SQL aggregates grouped by local day/week and `llmCategory` (D42), `LlmCall` sums, feedback counts; cached 60 s per user and period (D51). DB tests with seeded rows.
    - Done: `src/server/queries/stats.ts` runs three SQL aggregates for the period, all by the user's local day (`created_at AT TIME ZONE Settings.timeZone`): notes grouped by day and `llmCategory` (D42) with `count` and `Σ greatest(threadChars − cardChars, 0)`; `LlmCall` token sums and classify latency ÷ distinct threads (D44); rejections (REJECTED and old NOT_IMPORTANT) and "Deveria estar no quadro" by the click's day (D43). The time-saved calculation now has a grouped entry point, `summarizeTimeSaved`, which `computeTimeSaved` also goes through, so the snackbar and Stats still share one formula (a test proves grouped and one-by-one give the same answer). "Desde o início" starts on the first sync's local day (else the first note's) and counts in weeks from Monday. Cached per user, period, time zone and local day with `"use cache"` and `cacheLife({ stale: 30, revalidate: 60, expire: 120 })` (D51, read in `use-cache.md` and `cacheLife.md`); the session is read outside the cached function.
    - Tests: `tests/db/stats.db.test.ts` (local days across UTC midnight, llmCategory over the display category, 30 days and weeks, tokens and mean time, rejections, other users left out), `src/lib/time-saved.test.ts`.
    - Relevant files: `src/server/queries/stats.ts`, `src/lib/time-saved.ts`, `src/lib/stats.ts`.
  - [x] 6.3 The four KPI tiles.
    - Done: the four tiles in an auto-fit grid (`StatTile`): "Tempo economizado" black with the lime number ("4h 52min") and "≈ N min por dia" (plus "em N semanas" for Desde o início); "E-mails lidos pelo Pinbox" with "N foram para Ignorados"; "Viraram post-it" with "X,X% dos e-mails"; "Caracteres que você não leu" as "231 mil" / "1,2 mi" with "trocados por cards curtos".
    - Relevant files: `src/components/stats/Overview.tsx`, `src/components/stats/StatTile.tsx`.
  - [x] 6.4 Bar chart "Minutos economizados por dia/semana": axis maximum rule, gridlines, x-label rules, bars as buttons with `aria-label` and the orange hover/focus tooltip. Pure axis and label helpers in `src/lib/charts.ts` with tests.
    - Done: `SavedChart`: black bars with a 4 px top radius and 2 px gaps, y labels at 0, half and the maximum (next multiple of 30 per day or 100 per week, `axisMax`), `#DDDDDD` gridlines at half and the top. X labels: every bar as "Qui 03/12" for 7 dias, every 5th "dd/mm" for 30 dias and every 2nd week, always including the last (`showsBarLabel`). Each bar is a full-height button (a bigger target than the bar itself) named "Ter 08/12 · 60 min" or "Semana de 07/12 · 60 min"; hover or focus turns the bar orange and shows the black tooltip above it (hidden from screen readers, which read the button's name).
    - Tests: `src/lib/charts.test.ts`, `StatsScreen.test.tsx`.
    - Relevant files: `src/components/stats/SavedChart.tsx`, `src/lib/charts.ts`.
  - [x] 6.5 Pie "De onde vem a economia": fixed colors and order, 2 px gaps, direct labels with leader lines, the placement function (tested: labels never overlap), hover fade, `role="img"` with every slice in the `aria-label`.
    - Done: `SourcesPie`: the five sources in their fixed order and colors (new tokens `--color-chart-*` in `globals.css`), from 12 o'clock clockwise with 2 px white gaps; direct labels with `#8C8C8C` leader lines and "N min · P%" in bold, no legend. `placePieLabels` puts each label on its slice's side and pushes labels apart (34 px) inside the drawing, back up if the last one would fall off. Hovering a slice fades the others to 30% and its `<title>` gives name, minutes and share. `role="img"` with every slice in the `aria-label`. Empty sources get no slice; a period with no time saved shows "Ainda não há tempo economizado neste período." instead of an empty circle.
    - Tests: `src/lib/charts.test.ts` (500 random splits plus the hard cases: labels never closer than the gap, always inside, always on their slice's side), `StatsScreen.test.tsx`.
    - Relevant files: `src/components/stats/SourcesPie.tsx`, `src/lib/charts.ts`, `src/app/globals.css`.
  - [x] 6.6 "Como a gente calcula" and "Por baixo do capô" (model, tokens, mean time per conversation, rejection and "Deveria estar no quadro" shares).
    - Done: "Como a gente calcula" (cream) with the formula in a black monospace block and the four bullets, in the design's wording, with `READING_CPM` and `TRIAGE_SECONDS` read from `time-saved.ts`. "Por baixo do capô" (gray `<dl>`): the connected model in monospace ("Nenhum conectado" without one), tokens as "1,4 mi" / "46 mil", mean time per conversation as "2,4 s" ("—" without calls), and "Rejeitados" and "Deveria estar no quadro" as "N (X,X%)" of the period's post-its, as in the design.
    - Checked in the browser with the demo account: 7 dias, 30 dias (30 bars) and Desde o início (weeks).
    - Relevant files: `src/components/stats/Overview.tsx`.

- [x] 7.0 Stats for nerds: "Rejeitados"
  - [x] 7.1 Query: rejection events in the period (D43), reason counts, the category × reason matrix, rates per category, legacy `NOT_IMPORTANT` events counted without a reason. DB tests.
    - Done: the Stats query also loads every REJECTED and old NOT_IMPORTANT event in the period, by the click's local day (D43), newest first, with its note's title (else the thread subject; none when the thread was deleted). `summarizeRejections` (pure, in `src/lib/stats.ts`) counts them: the total and the old ones, the reason marks (one rejection can have several), the category × reason matrix by the category saved on the event, and per category the rejections and the post-its created in the period (rate = one ÷ the other). Old events count in the total and the rate but no reason column. The 20 newest go to "Mais recentes". `StatsData.now` is when the cached numbers were computed, so "Quando" matches them.
    - Tests: `tests/db/stats.db.test.ts` (titles, a deleted thread, the old kind, other kinds and older events left out), `src/lib/stats.test.ts`.
    - Relevant files: `src/server/queries/stats.ts`, `src/lib/stats.ts`.
  - [x] 7.2 Intro, the four tiles, the "Onde a IA erra" `<table>` with the shading function (tested: opacity formula, white text above 0.45, "·" for zero), the rate bars, the low-data note and the legacy footnote.
    - Done: `Rejections`: the intro, the black "Rejeitados" tile ("X,X% dos post-its do período") and one tile per reason ("P% das rejeições", of all reason marks). "Onde a IA erra" is a plain `<table>` named by its heading: categories as row headers, the three reasons, then "Taxa de rejeição" as "9,5% · 4 de 42" with a thin black bar on 0–100%. Cells use `matrixShade`: opacity 0.12 + 0.78 × count ÷ max, "·" on #F9F9F9 for zero, and white or black text by contrast (D53). The cream "Poucos dados ainda" note shows under 10 rejections; old ones get the footnote "N rejeições antigas sem motivo". The table scrolls sideways when narrow.
    - Tests: `src/lib/charts.test.ts` (formula, every count keeps 4.5:1, "·"), `StatsScreen.test.tsx`.
    - Relevant files: `src/components/stats/Rejections.tsx`, `src/lib/charts.ts`.
  - [x] 7.3 "Mais recentes": last 20, relative "Quando" in the user's time zone, title as `<th scope="row">` linking to the conversation, reason chips.
    - Done: "Mais recentes": Quando ("Agora há pouco" within the hour, "Hoje", "Ontem", else "Seg 07/12", in the user's time zone, `rejectionWhen`), the title as `<th scope="row">` linking to `/conversa/<id>` ("Conversa removida" without a link when the thread is gone), the category, and one chip per reason ("Sem motivo" for old ones). An empty period says "Nenhum post-it rejeitado neste período."
    - Checked in the browser with the demo account (30 dias: 5 rejections, 1 old).
    - Tests: `StatsScreen.test.tsx` (rows, row header link, empty state, axe), `src/lib/stats.test.ts`.
    - Relevant files: `src/components/stats/Rejections.tsx`, `src/lib/stats.ts`.

- [x] 8.0 Agenda: extraction, storage and `.ics`
  - [x] 8.1 `prompts/classify-thread.v2.md` and the `events` schema (max 5, lengths, statuses); the prompt gets message dates in the user's time zone (D47). New analyses use v2; v1 stays loadable. Check the Anthropic and Gemini schema relaxing still accepts it. Eval set: add a few made-up event cases.
    - Done: `prompts/classify-thread.v2.md` (v1 plus the `events` field, local message dates and an "Events" section: concrete dates only, `YYYY-MM-DDTHH:MM` or a date for all day, `end` null means one hour, statuses, the latest time when it changed, none for skipped threads). `PROMPT_VERSIONS["classify-thread"] = 2`; `loadPrompt(name, dir, version)` still loads v1. `thread-analysis.ts`: `events` optional, max 5, strict items (title ≤ 60, location ≤ 80, reason ≤ 120, participants ≤ 10, status `confirmed`/`proposed`/`awaiting_reply`); `start`/`end` are plain strings so one odd date doesn't fail the answer (8.2 drops it). Messages are dated in the user's time zone ("2026-12-09 10:00 (Wednesday)", D47); v1 keeps UTC. Schema relaxing keeps the limits in words (json-schema test). Eval: 4 made-up event cases (relative time, all day, vague, rescheduled) and an `events` score (same starts, any order).
  - [x] 8.2 `src/server/calendar/events.ts`: normalize start/end (default +1 h), all-day dates, time-zone conversion, drop unplaceable events; a deadline event for every `due_date` (req. 42). Unit tests.
    - Done: `src/server/calendar/events.ts`: `placeEvent` reads `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM[:SS]` (local, converted with `zonedToUtc`, DST-safe) or a time with an offset; `end` may be a time only (same day); no end or an end before the start gives one hour; all-day events are stored at 00:00 UTC of the date (also when the AI gave a time with `all_day`); impossible dates and unreadable text are dropped, the rest kept; repeats of (start, title) dropped. `deadlineEvent` makes the all-day `DEADLINE` from `due_date` ("O e-mail tem uma data limite."). `threadEventDrafts` joins both; none for skipped threads. 11 unit tests.
  - [x] 8.3 Upsert by (`threadId`, `start`, `title`), delete the thread's missing non-hidden events, none for skipped threads (D48). Wired into `process-thread`. DB tests.
    - Done: `syncThreadEvents` upserts by (`threadId`, `start`, `title`) and deletes the thread's other non-hidden events; a hidden event stays hidden when an answer repeats it (req. 51). `process-thread` saves them in the note's transaction; a skipped answer clears non-hidden events (D48); a failed analysis (gray note) leaves them alone. DB tests: UTC storage, deadline, one-hour default, update in place, removal, hidden kept, skipped, fallback.
  - [x] 8.4 `src/server/queries/agenda.ts`: one week (Monday start, user's time zone) or 60 days for the list, the next upcoming event, the colour from the note's category, hidden events left out.
    - Done: `src/lib/agenda.ts` (shared, pure): URL state (D52, week snapped to Monday), week days, local times, hour range 08–18 widened to the week (D32), overlap columns (`placeDay`), list groups Esta semana / Próxima semana / Mais adiante (D33), pt-BR labels. `src/server/queries/agenda.ts`: `loadAgenda` gives the week (by local day) or today to 60 days, hidden and other users' events left out, colour from the note's category (the AI's when a switch skipped it, D48), the selected event (`?evento=` or the next one still ahead) and the footer count. Not limited by the reading window (D49). Unit and DB tests.
  - [x] 8.5 `src/server/calendar/ics.ts` and `GET /agenda/[id]/ics` (owner only, read the route-handler guide first): one VEVENT, `UID`, `DTSTART`/`DTEND` with `VTIMEZONE` or `VALUE=DATE` (D50), `SUMMARY`, `LOCATION`, `DESCRIPTION`, line folding at 75 octets, escaping, CRLF, `pinbox-<slug>.ics`. Unit tests against RFC 5545.
    - Done: `src/server/calendar/ics.ts`: one VEVENT with `UID:<id>@pinbox`, `DTSTAMP`, `DTSTART`/`DTEND;TZID=` and a one-block `VTIMEZONE` with the zone's offset at the event (D50), or `VALUE=DATE` with an exclusive end; `SUMMARY`, `LOCATION`, `DESCRIPTION` (reason + conversation link) and `URL`; TEXT escaping, 75-octet folding that never splits a character, CRLF. `GET /agenda/[id]/ics` (`src/app/(app)/agenda/[id]/ics/route.ts`, read `route.md` first: `params` is a promise, `RouteContext`): 401 signed out, 404 for others' / hidden / unknown events, `pinbox-<slug>.ics` attachment, `no-store`. Checked in the browser with the demo account.

- [x] 9.0 Agenda: screen
  - [x] 9.1 `/agenda` page: title, subtitle, toolbar (week arrows, range heading, "Hoje", Semana/Lista), legend, URL state (D52).
    - Done: `/agenda` (`src/app/(app)/agenda/page.tsx`, `pageTitle.agenda`, Suspense with "Carregando seus compromissos…") and `src/components/agenda/AgendaScreen.tsx`: title and subtitle, toolbar (40 px arrows "Semana anterior"/"Próxima semana", the range heading "7 – 13 de dezembro de 2026" across months and years, "Hoje" back to this week, Semana/Lista `SegmentedControl` "Visualização"), legend with the four category swatches. Week and view go through `router.push` (`?semana=`, `?vista=lista`, D52); in Lista the arrows are disabled and the heading is "Próximos compromissos".
  - [x] 9.2 Week view: hour range (D32), day headers with today's circle and tint, "Dia todo" row, timed blocks, overlap columns (pure function, tested), event buttons with `aria-label`, selected border.
    - Done: Week grid: time column and 7 day columns at 48 px/hour over `hourRange` (D32), hour lines, weekday + day number with today's black circle (`aria-current="date"`) and a light lime tint, "Dia todo" row of chips, timed blocks (bold title, "10:00–11:30") placed by `placeDay` with overlap columns, minimum 30 min tall. Every event is a `<button>` named "Entrevista: etapa de system design, Qui 10/12, 10:00–11:30" ("…, Sáb 12/12, dia todo"); the selected one has a 2 px black border; each day is a labelled group. Scrolls sideways under 640 px.
  - [x] 9.3 List view (D33): the three groups and the row buttons.
    - Done: List: today to 60 days in "Esta semana" / "Próxima semana" / "Mais adiante" (D33), each row a button with the swatch, "Qui 17/12 · 10:00" (date only for all-day), title and participants. Empty: "Nenhum compromisso nos próximos 60 dias."
  - [x] 9.4 Detail panel: status chip, details, "Veio do e-mail" box, "Baixar .ics", default selection, the empty text and the footer line.
    - Done: Panel (`aside` "Detalhes do compromisso", `#F9F9F9`, 300 px min): status chip in the category's colours, title (24 px), Quando ("Qui 10/12 · 10:00–11:30" / "Sáb 12/12 · Dia todo") / Onde / Quem ("Ana, Bruno e Carla", "—" when empty), "Veio do e-mail" with the subject linking to `/conversa/<threadId>` and the reason, "Baixar .ics" (link to the 8.5 route) and "Não é um compromisso". Selection: `?evento=` or the next upcoming event; clicking updates the URL without a reload. Empty text and the footer "N compromissos encontrados nos seus e-mails, de hoje até 22/01." plus the design's note about removal.
  - [x] 9.5 "Não é um compromisso": `hidden = true`, `NOT_AN_EVENT` event, the snackbar with "DESFAZER" (`hidden = false`).
    - Done: `src/server/calendar/hide.ts` + server actions (`src/app/(app)/agenda/actions.ts`, session and uuid checked): hiding sets `hidden = true` and saves `NOT_AN_EVENT` with `calendarEventId` and the note's category, in one transaction; "Desfazer" sets `hidden = false` and deletes that feedback event so an undone click counts nowhere (same as the board's undo). The screen removes the event at once, clears the selection, shows "Removido da agenda." with DESFAZER and refreshes the footer count. Errors show "Não foi possível remover. Tente de novo." DB tests (owner only) and UI tests (axe). Checked hide and undo in the browser with the demo account.

- [ ] 10.0 Sidebar, accessibility and polish
  - [ ] 10.1 Sidebar: 280 px, Stats button with tooltip and lime active state, Agenda nav item, `sidebarSection` for `/stats` and `/agenda`. Tests.
  - [ ] 10.2 Accessibility pass on every new and changed screen: axe in the browser (contrast included), keyboard walkthrough, focus trap in the dialog, tooltips on focus, 44 px targets, charts' labels.
  - [ ] 10.3 Mobile pass below 800 px: Stats tiles and charts, the matrix (scrolls sideways), the Agenda week (scrolls sideways) and detail panel (stacks below).
  - [ ] 10.4 README: the new screens, `pnpm notes:backfill-chars`, and what Pinbox never does with Google Calendar. Final run of every check.
