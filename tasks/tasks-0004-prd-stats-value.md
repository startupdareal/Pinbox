# Tasks: Pinbox v4 — Stats for nerds shows time, coverage and trust

Source: [`0004-prd-stats-value.md`](0004-prd-stats-value.md) · Builds on [`tasks-0001-prd-pinbox-mvp.md`](tasks-0001-prd-pinbox-mvp.md), [`tasks-0002-prd-pinbox-v2.md`](tasks-0002-prd-pinbox-v2.md) and [`tasks-0003-prd-landing-video.md`](tasks-0003-prd-landing-video.md) (D1–D70 still apply unless changed below) · Design: Stats for nerds (Visão geral) and Quadro artboards of https://claude.ai/code/artifact/cbeec7cf-d9a7-4356-ba30-f0de24150848 · Owner's spec (pt-BR): https://claude.ai/artifact/UXFjoBrVEnNxoQhiTnNkha

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (AGENTS.md).

Hard rules: never store email text (the ledger holds character counts and dates only, and `tests/guards/schema.test.ts` keeps passing); the Gmail read-only and Calendar guard tests keep passing; the SQL and `time-saved.ts` give the same numbers, with a test that compares them; no secrets in commits.

## Relevant Files

### Schema and writing the ledger

- `prisma/schema.prisma`: new model `TimeSavedEntry` (D71) and `Note.coveredUntil` (D72); relations from `User` and `Note`.
- `prisma/migrations/<timestamp>_v4_time_saved_entries/migration.sql` (new): the table, its `(user_id, day)` index and the column.
- `tests/guards/schema.test.ts`: no change expected; it must still pass with the new model (counts and dates only).
- `src/server/analysis/process-thread.ts`: per-message characters, which messages are new (D72), and the entry in the note's transaction (D73, D74).
- `src/server/notes/time-entries.ts` (new): pure helpers — the new messages after `coveredUntil`, the entry to write, the local `day`.
- `src/server/notes/backfill-time-entries.ts` + `scripts/backfill-time-entries.ts` (new): `pnpm notes:backfill-time-entries` (req. 14, D78).
- `package.json`: the `notes:backfill-time-entries` script.
- `tests/db/process-thread.db.test.ts`: first analysis, a new message, no new message, failed analysis then success.
- `tests/db/backfill-time-entries.db.test.ts` (new).

### Calculation and queries

- `src/lib/time-saved.ts`: `summarizeTimeSaved` extended (avoided, triage, with, without, pages, no-time-data count, per-day bars); `TRIAGE_SECONDS = 6` comes back; `charsNotRead` goes; `resolvedSnackbar` reads the note's entries (req. 13).
- `src/lib/time-saved.test.ts`: the PRD's list (floor at zero, rejected and undone, rescued, switched-off type, new messages only, "—" cases, `max(0, …)`, bars add up).
- `src/lib/stats.ts`: `statsRange` start for "Desde o início" (D80), days for "≈ N min por dia" (D79), `summarizeRejections` on the new `created` (req. 28); new pure summaries for Coverage and Trust.
- `src/server/queries/stats.ts`: entries grouped by `day`, the note's current `category` and `status` (D75); coverage, trust and calendar counts; the 60 s cache (D51) also serves the board line.
- `src/server/queries/board.ts`, `src/lib/board.ts`: each note's saved characters from its entries, for the snackbar.
- `tests/db/stats.db.test.ts`: the new rules on the database, and the SQL = TypeScript comparison on one fixture.

### UI

- `src/components/stats/StatsScreen.tsx`: header subtitle; "Ver onde a IA erra" switches the tab like the tab bar does (D52).
- `src/components/stats/Overview.tsx`: the Time tiles, the "sem dados de tempo" note, the empty state, the block order.
- `src/components/stats/Coverage.tsx` (new): "O que não passou batido".
- `src/components/stats/Trust.tsx` (new): "Acerto da triagem" with the low-data strip.
- `src/components/stats/SavedChart.tsx`: title, tooltip and label text, no 1% minimum.
- `src/components/stats/SourcesPie.tsx`: title; the Ignorados slice is triage.
- `src/components/stats/StatTile.tsx`: an optional category square (Coverage).
- `src/components/stats/Rejections.tsx`: no visible change; uses the new `created`.
- `src/components/stats/StatsScreen.test.tsx` and new tests for each block.
- `src/components/board/DailySummaryCard.tsx` (+ test): the 7-day line (req. 29).
- `src/app/(app)/quadro/page.tsx`: passes the 7-day numbers to the card.
- `src/lib/copy.ts` or the components' own copy objects: the new pt-BR strings, written once.

### Demo

- `src/demo/views.ts`, `src/demo/world.ts`, `src/demo/more-data.ts`: entries for the demo's notes, Stats and the board line under the new rules (D83).
- `src/demo/demo.test.ts`.

## Decisions (Open Questions, review points and changes to D1–D70)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### Open Questions in the PRD (defaults kept)

| #   | Question | Decision |
| --- | --- | --- |
| D71 | The ledger (req. 2) | A table `time_saved_entries`: `id`, `userId`, `noteId` (cascade on the note), `day` (`@db.Date`), `newChars`, `cardChars`, `noTimeData` (boolean, req. 2 and 22), `createdAt`. Index `(userId, day)`. Ints, a date and a flag: no text, so the schema guard passes untouched. |
| D72 | Knowing which messages are new (req. 2) | `Note.coveredUntil` (timestamp, null until the first entry): the `sentAt` of the newest message an entry with time data covered. New messages = visible messages with `sentAt > coveredUntil`. No per-message flag. A message that arrives later with an older `sentAt` than the marker isn't counted; that's rare and it only under-counts. |
| D73 | What an entry counts | The same cleaned characters `threadChars` uses today (every visible message of the thread, the user's own replies included, before the token cap), but only for the new messages. `cardChars` is the card after this analysis. `day` = the local day, in `Settings.timeZone` when written, of the newest message the analysis covered. |
| D74 | A failed analysis (the gray note) | Writes an entry with `newChars = 0`, `noTimeData = true`, and **doesn't move `coveredUntil`**. The next successful analysis of that note deletes its `noTimeData` entries in the same transaction and writes one real entry for every message after the marker. So a fixed note gets its time once, and isn't counted both as "sem dados de tempo" and in Time. A failure after a failure also replaces the older flagged entry, so a note has at most one. |
| D75 | Which category and status Stats uses (req. 3) | The note's **current** `category` and `status`, joined at query time. A valid post-it: category ≠ `SKIPPED` and status ≠ `REJECTED`; `OPEN`, `DONE` (Resolvido) and `EXPIRED` all count. "Resolvidos" = `DONE` now. A rescued note counts in its board category (the AI's, or Para saber when the AI skipped it). **Replaces D42 for the Visão geral tab**; the Rejeitados matrix keeps the category saved on the event. |
| D76 | 6 s per ignored email (OQ 1) | Kept: `TRIAGE_SECONDS = 6` per entry of a note whose current category is `SKIPPED`, any status. Not measured. **Replaces D69.** |
| D77 | 1,166 characters per minute (OQ 2) | Kept (D30). |
| D78 | Open post-its count (OQ 3) and arrival date in the chart (OQ 4) | Both kept as the PRD says: open and resolved count; bars by the entry's `day`. |

### Gaps the PRD leaves open

| #   | Question | Decision |
| --- | --- | --- |
| D79 | "≈ N min por dia" (req. 10) | Tempo de volta ÷ the days of the period from its first day with data to today. The first day with data is the earliest entry's day or the first sync's day, whichever is earlier: the first sync reads `readWindowDays` back, so email from before the sync day is real data. One definition for the card, the chart and the board line. (The PRD's "days inside the reading window" read literally would divide a 30-day period by 7 for a 7-day window; this keeps the owner's spec: "dias anteriores ao e-mail mais antigo lido não entram na conta".) |
| D80 | Where "Desde o início" starts (req. 9) | The same first day with data as D79, not the first sync's day. Otherwise the backlog the first sync reads (dated before the sync, by arrival) would be in "7 dias" but missing from "Desde o início". Weeks still start on Monday. |
| D81 | Counts in the Time and Trust blocks | "Ruído filtrado" = entries of `SKIPPED` notes in the period. "de N lidos" = every entry in the period, any category or status, `noTimeData` included. "created" (req. 20, 28) = distinct notes with an entry in the period whose category isn't `SKIPPED`, rejected ones included; the Rejeitados tab's rate and matrix divide by the same number, per current category. "N post-its sem dados de tempo" = distinct valid post-its with a `noTimeData` entry in the period. |
| D82 | "N datas entraram na agenda" (req. 18) | `CalendarEvent`s whose `createdAt` is in the period (local day) and `hidden = false` ("Não é um compromisso" sets `hidden`). Deadline events count: they're dates too. |
| D83 | The demo's numbers (req. 31) | The demo keeps its own fictional inbox, gives each note one entry and follows every rule here. It doesn't add ~900 fake ignored emails to reproduce the canvas sample (942 ignored, 4h 52min): that would flood `/demo/quadro/ignorados`. The canvas keeps its sample numbers; a demo test checks the rules (the tiles add up, the bars add up). **Review point:** say if the demo must show the canvas numbers. |
| D84 | The Time block's heading (PRD §6: every block a `<section>` with a heading) | The design has no visible title above the four tiles. The section gets a visually hidden `<h2>` "Tempo de volta no período" (the design's `aria-label`). |
| D85 | The resolve snackbar (req. 13) | Its minutes = Σ over the note's entries of `max(0, newChars − cardChars) ÷ 1166`. The board query sends each note that sum in characters instead of `threadChars`/`cardChars`. A note with no time (D36) keeps the one-line snackbar. |
| D86 | The backfill (req. 14) | `pnpm notes:backfill-time-entries`, one entry per note without entries: `day` = local day of `thread.lastMessageAt`, `newChars = threadChars`, `cardChars = cardChars`. With time data (`threadChars > 0`), `coveredUntil` = the newest `MessageMeta.sentAt` of the thread. With `threadChars = 0` (failed analyses; old notes if D70's script wasn't run), the entry has `noTimeData = true` and the marker stays null (D74), so a later analysis can still measure it. Run after `pnpm notes:measure-chars`. Safe to run again; prints counts only. |
| D87 | Time zone changes (Tech. §7) | An entry's `day` is fixed when written. After a time zone change, old entries keep their day; new ones use the new zone. Accepted, as the PRD says. |
| D88 | `Note.threadChars` after v4 | Kept and still written (the whole conversation), for D70's script and the backfill. Stats and the snackbar stop reading it. |

### Changes to D1–D70

| #   | What v4 changes |
| --- | --- |
| D1  | **Extended:** "Desconectar Gmail" also deletes the user's `TimeSavedEntry` rows (they go with the notes, by cascade). |
| D35 | **Changed:** notes from before v2 get one entry from the backfill (D86); unmeasured ones are flagged "sem dados de tempo" instead of silently counting 0. |
| D42 | **Replaced for Visão geral** (D75): the note's current category. The Rejeitados matrix is unchanged. |
| D43 | **Changed denominator:** "post-its created in the period" = notes with an entry in the period (D81), not notes whose `createdAt` is in it. Rejections still count by click date. |
| D51 | **Extended:** the board's 7-day line reads the same cached 7-day Stats data. |
| D69 | **Replaced** (D76): ignored emails count 6 s per entry, not their conversation. |
| D70 | **Unchanged**, and now a prerequisite: its measured `threadChars` feed the backfill. |
| Design notes §7 | **Replaced:** the "Quando conta" text added after v2 ("todo post-it gerado conta no dia em que a IA o criou…") becomes req. 26's ("cada e-mail conta no dia em que chegou…"), and D69's bullets ("Ignorados contam pelos caracteres", the "em post-its e Ignorados" tile note) go. `design-changes.md` is updated to match. |

## Tasks

- [x] 1.0 Schema: `TimeSavedEntry` and the note's coverage marker
  - [x] 1.1 Add `TimeSavedEntry` (D71) and `Note.coveredUntil` (D72) to `schema.prisma`, with the relations and the `(userId, day)` index. Create the migration with `prisma migrate dev`.
    - Done: `TimeSavedEntry` (`time_saved_entries`: `day` as a date, `newChars`, `cardChars`, `noTimeData`, `createdAt`; cascade from the user and the note) with indexes on `(userId, day)` for Stats and `(noteId)` for the per-note sums (snackbar, D74's replace). `Note.coveredUntil` is a nullable timestamp. Migration `20261212042031_v4_time_saved_entries` applied to the dev database; it only adds a column and a table. `prisma format` realigned three existing lines (whitespace only). Nothing writes or reads the new fields yet.
    - Tests: schema guard (5), typecheck, lint, unit + ui (1430), db (249), `pnpm build`.
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261212042031_v4_time_saved_entries/migration.sql`.
  - [x] 1.2 Run the schema guard and the DB schema test; add a DB case: deleting a note deletes its entries, and "Desconectar Gmail" leaves none (D1).
    - Done: `schema.db.test.ts` gains a case: deleting a note deletes its entries and leaves the other note's, and deleting a thread takes its note's entries (D20). The "user deleted" case now also counts notes and entries. `disconnect.db.test.ts` seeds one entry per user: after "Desconectar Gmail" the deletion job leaves none, and the other user's entry stays (D1). No change to the job itself: it deletes threads, which take their notes and the notes their entries; only its comment says so now. The test reset (`TRUNCATE users CASCADE`) already clears the new table.
    - Tests: `tests/db/schema.db.test.ts`, `tests/db/disconnect.db.test.ts`; schema guard; typecheck, lint, unit + ui (1430), db (250), `pnpm build`.
    - Relevant files: `tests/db/schema.db.test.ts`, `tests/db/disconnect.db.test.ts`, `src/server/account/delete-data.ts`.

- [x] 2.0 Writing entries, and the backfill
  - [x] 2.1 `src/server/notes/time-entries.ts`: pure helpers — the new messages after a marker, the entry for an analysis (`day` in the user's zone, `newChars`, `cardChars`), the marker after it. Unit tests: first analysis, new messages only, nothing new, empty marker.
    - Done: `newMessages(messages, coveredUntil)` keeps the messages sent after the marker (all of them without one; a message exactly at the marker counts as covered). `ledgerUpdate({ messages, coveredUntil, cardChars, timeZone, failed })` returns the entry to write (or null when nothing is new), the marker after it and whether to replace the note's "no time data" entries. With time data: `newChars` = Σ characters of the new messages, `day` = local day of the newest one, marker moves to it. Failed: 0 characters, flagged, marker unchanged (D74). `dayToDate` gives the `@db.Date` value. Counts and dates only.
    - Tests: `src/server/notes/time-entries.test.ts` (12: first analysis, new message only, nothing new, failed, success after failure, the user's time zone across midnight, messages out of order, empty thread, `dayToDate`). Two mutations (moving the marker on a failure; counting the message at the marker as new) each failed tests; files restored. Typecheck, lint, unit + ui (1442), db (250), `pnpm build`.
    - Relevant files: `src/server/notes/time-entries.ts`, `src/server/notes/time-entries.test.ts`.
  - [x] 2.2 `process-thread.ts`: keep per-message characters; in the note's transaction, write the entry and move `coveredUntil` (D73); write nothing when nothing is new; on a failed analysis, the flagged entry without moving the marker, and on the next success replace the flagged entries (D74). DB tests for the four cases, plus one where the user's settings zone sets `day`.
    - Done: `process-thread.ts` reads the note's `coveredUntil`, asks `ledgerUpdate` what this analysis adds (from the cleaned messages it already has: `sentAt` and `fullChars`, the card's characters, `Settings.timeZone`, failed or not), and in the note's transaction saves the new marker, deletes the note's "no time data" entries when told to, and writes the entry. The AI call, the note and the events are unchanged.
    - Tests: `tests/db/process-thread.db.test.ts` gains 6 cases (first analysis = one entry equal to `threadChars`; nothing new writes nothing; a new message adds an entry for it alone and the two add up to `threadChars`; two failures leave one flagged entry and no marker; a good answer replaces the flagged entry; Tokyo vs. São Paulo day). Turning off the replacement failed 2 of them; file restored. Typecheck, lint, unit + ui (1442), db (256), `pnpm build`.
    - Relevant files: `src/server/analysis/process-thread.ts`, `tests/db/process-thread.db.test.ts`.
  - [x] 2.3 `pnpm notes:backfill-time-entries` (D86): script, logic and DB tests (one entry per note, flagged when unmeasured, marker set only with time data, a second run writes nothing, counts only in the output). Run it on the local database after a fresh `pnpm notes:measure-chars`.
    - Done: `pnpm notes:backfill-time-entries` (`scripts/backfill-time-entries.ts` → `src/server/notes/backfill-time-entries.ts`): in one transaction, one SQL `INSERT … SELECT` writes an entry for every note without one (`day` = local day of `thread.lastMessageAt` in the user's zone, `newChars = threadChars`, flagged when 0), then sets `coveredUntil` to the thread's newest message for the entries with time data. Counts only in the output. Local run, after `notes:measure-chars` (0 left to measure): 162 entries written, 3 flagged (failed analyses), 159 markers set; a second run wrote 0. With the 1 entry the restarted worker wrote meanwhile: 163 notes, 163 entries, 4 flagged, 159 markers.
    - Tests: `tests/db/backfill-time-entries.db.test.ts` (4: entry and marker, day across midnight in São Paulo; a flagged note gets no marker; notes with entries skipped and a second run writes 0; each user's own zone). Typecheck, lint, unit + ui (1442), db (260), `pnpm build`.
    - Relevant files: `scripts/backfill-time-entries.ts`, `src/server/notes/backfill-time-entries.ts`, `tests/db/backfill-time-entries.db.test.ts`, `package.json`.

- [x] 3.0 `time-saved.ts`: the extended single calculation
  - [x] 3.1 Req. 1, 4–8. New input: entries grouped by `day`, current category and validity (valid post-it, ignored, rejected), with `newChars`, avoided characters, `cardChars`, entry count and flagged count. Output: `avoided`, `triage`, `total`, `without`, `with`, `reduction` (null under 1 min), `pages`, `noTimeData`, `bySource`, `buckets`. `TRIAGE_SECONDS = 6` back; `charsNotRead` removed.
    - Done: `summarizeLedger(groups, period)` in `time-saved.ts`, over `LedgerGroup`s (day, current category, rejected; entry count, flagged count, and the sums of `newChars`, `cardChars` and `max(0, new − card)` over entries with time data). Returns `avoided`, `triage`, `total`, `without`, `with`, `reduction` (null when "sem" < 1 min), `pages`, `ignored`, `emails`, `noTimeData`, `bySource` and the day/week `buckets`. `groupLedger(entries)` does in TypeScript what the SQL will do (4.1). `TRIAGE_SECONDS = 6` and `PAGE_CHARS = 2000` are back. The old `summarizeTimeSaved`/`charsNotRead` stay until the Stats query and page switch over (4.1, 5.x), then go, and `summarizeLedger` takes the name `summarizeTimeSaved`: that keeps the page working between commits.
    - Relevant files: `src/lib/time-saved.ts`.
  - [x] 3.2 Tests from Tech. §7: floor at zero; rejected and undone (req. 11); rescued (req. 12); a switched-off type counted as triage; new messages only; `sem` < 1 min gives null ("—"); 0 created gives null; the `max(0, …)` guard; the bars add up to the total; the tiles add up (avoided + triage = total).
    - Done: `src/lib/time-saved-ledger.test.ts` (17): constants; avoided and triage; floor at zero; new messages only; rejected then undone; rescued; switched-off type as triage; flagged entries outside Time; com/sem and the reduction; "—" under 1 min; empty period; the period's days only; daily and weekly bars add up to the total; the pie adds up; the design's 942 ignored = "1h 34min". Mutations (no floor; rejected counted) each failed 2 tests; restored. The trust guards ("—" at 0 created, `max(0, …)`) belong to the trust summary and are tested in 4.2.
    - Tests: `src/lib/time-saved-ledger.test.ts`.
  - [x] 3.3 `resolvedSnackbar` from the note's entries (D85), with its existing tests updated.
    - Done: `noteTime(entries, cardChars)` adds a note's entries up (`conversationChars`, `savedChars` per entry with its own card, flagged ones skipped); `resolvedSnackbar` takes it (same copy). `BoardNote.threadChars/cardChars` became `time: NoteTime`, from the note's `timeEntries` in `loadBoardNotes`; the demo gives each note one entry until 7.2.
    - Tests: `src/lib/time-saved.test.ts` (+3: entries with their own cards, flagged only gives one line, minutes from the entries' sum), `tests/db/board.db.test.ts` (a resolved note's ledger), the board fixtures. Typecheck, lint, unit + ui (1462), db (260), `pnpm build`.
    - Relevant files: `src/lib/time-saved.ts`, `src/lib/board.ts`, `src/server/queries/board.ts`, `src/components/board/BoardScreen.tsx`, `src/demo/views.ts`, tests.

- [x] 4.0 Stats queries
  - [x] 4.1 `stats.ts`: entries joined to the note's current `category` and `status`, grouped by `day` (D75), feeding 3.1. Range start (D80) and days for the daily mean (D79).
    - Done: `ledgerGroups(db, userId, range)` in `src/server/queries/stats.ts`: entries in the period joined to their note, grouped by `day`, current `category` and `status = REJECTED`, with the entry count, the flagged count and the three character sums over entries with time data. `loadStats` returns `overview.ledger = summarizeLedger(…)`. `firstDay` (D80) = the earlier of the first sync's day and the earliest entry's day, then the first note's day as before; `statsRange` takes it, and for 7 and 30 days `range.days` now counts from that day when it falls inside the period (D79). The v2 `timeSaved` stays in `overview` until 5.x moves the page.
  - [x] 4.2 Coverage (per category: distinct valid post-its with an entry in the period, and how many are `DONE`), trust (`created`, `rejected`, `shouldBeOnBoard`, ignored + rescued for "de N ignorados") and calendar counts (D81, D82). `summarizeRejections` uses the new `created` per current category (req. 28).
    - Done: `periodNoteCounts` (notes with an entry in the period, by current category and status), `calendarDates` (events created in the period, local day, not hidden) and `shownCategories` (Settings switches) feed `summarizeCoverage` and `summarizeTrust` in `src/lib/stats.ts`. Trust: `created` (rejected included), `rejected` and rescued (D43 click dates), `hitRate = max(0, 1 − rejected ÷ created)` or null, `ignoredSeen = ignored entries + rescued`, `fewData` under 30 (`LOW_DATA_POST_ITS`). `summarizeRejections(events, createdByCategory(counts))`: Rejeitados divides by the same `created`. The demo's `statsData()` builds the same fields from one entry per note until 7.2.
  - [x] 4.3 Keep the 60 s cache (D51) and expose the 7-day numbers for the board line. DB tests: the PRD's rules on fixtures, and the SQL = TypeScript comparison (the same entries through the SQL aggregate and through `summarizeTimeSaved` per entry give the same numbers).
    - Done: the 60 s cache is unchanged; `getBoardWeek()` reads the same cached "7 dias" data and `boardWeek(overview)` gives `{minutes, postIts, rejected}` or null (no post-its: the line is hidden). Tests: `src/lib/stats.test.ts` (+10: D79 days, coverage, switched-off tiles, trust, the "—" and floor cases, fewer than 30, boardWeek); `tests/db/stats.db.test.ts` gives every fixture note an entry, as the backfill does, and adds 8 cases: SQL = TypeScript for 7, 30 and Desde o início and group by group (mutations: no floor in SQL, flagged chars counted; each failed it), current category and status (rescued, switched off, rejected then undone), later entries on their own day, coverage and calendar dates, hidden tiles, trust and Rejeitados' denominator, the first day with data. Typecheck, lint, unit + ui (1472), db (268), `pnpm build`.
    - Relevant files: `src/server/queries/stats.ts`, `src/lib/stats.ts`, `src/demo/views.ts`, `src/lib/stats.test.ts`, `src/components/stats/StatsScreen.test.tsx` (fixture), `tests/db/stats.db.test.ts`.

- [x] 5.0 Visão geral: header, Time, Coverage, Trust
  - [x] 5.1 Header subtitle (req. 15). Time block: four tiles in order (req. 16), the hidden heading (D84), "≈ N páginas", "**1h 34min de triagem**" in bold, "—" with "Poucos e-mails para comparar", and the "N post-its sem dados de tempo ficaram de fora." note (hidden at 0).
    - Done: new subtitle; the Time block is a `section` named by an `sr-only` h2 "Tempo de volta no período" (D84) with the four tiles in order, "≈ N páginas", the triage time in `<strong>`, "—" + "Poucos e-mails para comparar" when `reduction` is null, and the no-time-data note (singular and plural, hidden at 0). `StatTile`'s note takes a React node. `formatSavedTotal` pads minutes after hours ("5h 04min", as the PRD writes it). The page reads only the ledger now, so the v2 note-based calculation is gone (`computeTimeSaved`, `summarizeTimeSaved`, `charsNotRead`, `savedMinutes`, the `noteGroups` query and `overview.timeSaved`); the new names stay (`summarizeLedger`, `LedgerSummary`, `overview.ledger`) instead of the rename planned in 3.1, since they say what they read.
  - [x] 5.2 Coverage block (req. 17–18): one tile per switched-on category with its 16 px square, "N resolvidos", the line with the `/agenda` link.
    - Done: a list of tiles for the switched-on categories (`coverage.shown`), each with its 16 px square in the pie's color (`aria-hidden`, the label always there), count and "N resolvido(s)"; the line under it links "agenda" through `routes.agenda` (so the demo stays in `/demo`).
  - [x] 5.3 Trust block (req. 19–21): the two tiles, "—" at 0 created, the low-data strip under 30, and "Ver onde a IA erra" switching to Rejeitados and `?aba=rejeitados`.
    - Done: "Acerto da triagem" with the two tiles ("94,5%", "—" at 0 created), the cream low-data strip under 30, and "Ver onde a IA erra" (a 44 px button with the orange 2 px underline) switching to Rejeitados, writing `?aba=rejeitados` and moving focus to that tab. "Por baixo do capô" divides by `created` too (6.x reviews its copy).
  - [x] 5.4 Empty state: "Ainda não há e-mails lidos neste período.", Time and Coverage at 0, chart and pie hidden (req. 22). Component tests for each block and state, each with an axe check.
    - Done: with no entries, "Ainda não há e-mails lidos neste período." above the tiles, zeros everywhere, chart and pie hidden. Tests: `StatsScreen.test.tsx` (32): the Time tiles, "—", singular note, Coverage, hidden category, Trust, "—" + strip, the link by click and by keyboard, empty state, axe on the default, edge and empty states. The old v2 cases in `time-saved.test.ts`, `demo.test.ts` and `tests/db/stats.db.test.ts` became ledger cases (resolving changes nothing, rejecting takes the time out, undo brings it back). Checked `/demo/stats` in the browser: the blocks match the design, 1h 19min + 2 min = 1h 21min, "Ver onde a IA erra" opens Rejeitados with focus, no console errors. Typecheck, lint, unit + ui (1475), db (268), `pnpm build`.
    - Relevant files: `src/components/stats/Overview.tsx`, `StatTile.tsx`, `StatsScreen.tsx`, `StatsScreen.test.tsx`, `src/lib/time-saved.ts`, `src/lib/time-saved.test.ts`, `src/server/queries/stats.ts`, `src/demo/views.ts`, `src/demo/demo.test.ts`, `tests/db/stats.db.test.ts`.

- [x] 6.0 Chart, pie, "Como a gente calcula", "Por baixo do capô", Rejeitados
  - [x] 6.1 Chart (req. 23): new titles, "Sex 11/12 · 51 min de volta" in the tooltip and `aria-label`, bars of height 0 on empty days.
    - Done: "Minutos de volta por dia/semana", "Sex 11/12 · 51 min de volta" (and "Semana de 02/11 · 40 min de volta") in the tooltip and `aria-label`, and no 1% minimum: a day with 0 minutes has a bar of height 0. The bars come from `ledger.buckets` (entry days), which add up to Tempo de volta (tested in `time-saved-ledger.test.ts`).
  - [x] 6.2 Pie (req. 24): title "De onde vem o tempo de volta"; Ignorados is triage.
    - Done: "De onde vem o tempo de volta"; the slices are `ledger.bySource` (Ignorados = triage). Its own empty text became "Ainda não há tempo de volta neste período." (shown only when every entry lacks time data; with no entries the pie is hidden).
  - [x] 6.3 "Como a gente calcula" (req. 25–26): the new formula and the six items, exactly as written. "Por baixo do capô" (req. 27): the two feedback rows go; Modelo, tokens and latency stay.
    - Done: the new formula and the six items, exactly as req. 25–26 write them; "Por baixo do capô" keeps Modelo, tokens and latency, and the two feedback rows are gone (with `countWithShare`, now unused).
  - [x] 6.4 Rejeitados (req. 28): no visible change; a test that its rate divides by the same `created` as "Post-its certeiros". Update `design-changes.md` §7 (not committed).
    - Done: Rejeitados unchanged on screen; `src/lib/stats.test.ts` checks that `summarizeRejections` and `summarizeTrust` give the same `created` from the same counts (the DB test in 4.3 checks it through `loadStats`). `design-changes.md` §7 lists what the app adds to the v4 design and drops the replaced "Quando conta" and D69 notes (not committed). Tests: `StatsScreen.test.tsx` (33: exact formula and items, hood rows, zero-height bar, new titles and labels). Typecheck, lint, unit + ui (1477), db (268), `pnpm build`.
    - Relevant files: `src/components/stats/SavedChart.tsx`, `SourcesPie.tsx`, `Overview.tsx`, `StatsScreen.test.tsx`, `src/lib/stats.ts`, `src/lib/stats.test.ts`.

- [x] 7.0 Board line and demo
  - [x] 7.1 `DailySummaryCard`: the 7-day line (req. 29) with its three states (normal, "nenhum rejeitado", hidden), the lime time, the "Ver stats" link; `?dias=` doesn't change it; the resolve snackbar's copy doesn't change (req. 30). The board page reads the cached 7-day data. Tests with axe.
    - Done: `DailySummaryCard` takes `week: BoardWeek | null` and adds the full-width line under the counts (white 20% top border, 16 px padding, 14 px medium): "Nos últimos 7 dias: **N de volta** · N post-its, N rejeitados · Ver stats", the time in lime, "nenhum rejeitado" at 0, singulars, hidden when `week` is null. "Ver stats" goes through `routes.stats` (stays in `/demo` there). The board page loads `getBoardWeek()` next to `getBoardData()`, so `?dias=` never reaches it. The snackbar copy is unchanged. Tests: `DailySummaryCard.test.tsx` (+3: the line with axe, "nenhum rejeitado", hidden).
  - [x] 7.2 Demo (D83): entries for the demo's notes; `/demo/stats` and the demo board line follow the rules. `demo.test.ts` updated.
    - Done: as D83 says, each demo note has one entry (its thread's last message day, flagged without a measure), placed by its live category and status, so `/demo/stats` and the demo board line follow every rule; the demo keeps its own inbox, not the canvas's 942 ignored emails. The demo board passes `boardWeek(statsData(…, "7", …))`. Tests: `demo.test.ts` (+1: the line equals Stats' 7 dias and counts a new rejection). Checked in the browser: `/demo/quadro?dias=1` shows "1h 21min de volta · 27 post-its, 4 rejeitados", the same as `/demo/stats`, no console errors. Typecheck, lint, unit + ui (1481), db (268), `pnpm build`.
    - Relevant files: `src/components/board/DailySummaryCard.tsx`, `DailySummaryCard.test.tsx`, `src/app/(app)/quadro/page.tsx`, `src/demo/DemoApp.tsx`, `src/demo/demo.test.ts`.

- [x] 8.0 Final checks
  - [x] 8.1 Accessibility: axe on Visão geral (all states) and the board; keyboard to "Ver onde a IA erra" and "Ver stats"; 44 px targets.
    - Done: axe passes on Visão geral (default, edge and empty states), on the board's summary card with the line, and on Rejeitados. In the browser: "Ver onde a IA erra" is a 44 px button reached by Tab and Enter (tested), and moves focus to the Rejeitados tab; "Ver stats" is a link reached by Tab, inline in a sentence (17 px tall, which WCAG 2.5.8's inline exception allows; req. 29 asks no hit area for it). The headings read in order, the Time one for screen readers only.
  - [x] 8.2 Copy check against the PRD, string by string, and pt-BR number formats ("94,5%", "1.166").
    - Done: every quoted string in PRD §4.2–4.12 checked against the source by script. Literal ones match; the 27 not found verbatim are templates with N or the PRD's sample numbers (covered by exact-text tests: "94,5%", "1.166", "1.006", "5h 04min", "Sex 11/12 · … min de volta", "nenhum rejeitado") or strings the PRD removes ("E-mails lidos pelo Pinbox", "Viraram post-it", "Caracteres que você não leu", the two hood rows), which are gone.
  - [x] 8.3 Manual check of the three periods in the demo (screenshots allowed) and on the local data (counts only, no screenshots of real mail). Typecheck, lint, every test project, `pnpm build`.
    - Done: demo, three periods: 7 dias 1h 19min + 2 min = 1h 21min, 27 created, 85,2%; 30 dias 3h 08min + 5 min = 3h 13min, 58 created; Desde o início 4h 24min + 8 min = 4h 32min in 9 weeks, 78 created; the board line shows the 7-day numbers with any `?dias=`. Local data by SQL, counts only: 7 dias 127 emails read (73 ignored), ≈ 108 min avoided + 7 min triage ≈ 1h 56min, 54 created, 4 without time data; 30 dias and Desde o início 163 read (90 ignored), ≈ 169 + 9 min ≈ 2h 58min, 73 created. Before v4 the same data gave ≈ 289 and 364 min: ignored emails now count 6 s of triage, not their whole text (D76). Typecheck, lint, unit + ui (1481), db (268), `pnpm build` on 6897e71; 8.x changed no code.
