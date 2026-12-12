# Tasks: Pinbox v5 — "Aguardando resposta": emails you sent that are still waiting for a reply

Source: [`0005-prd-awaiting-reply.md`](0005-prd-awaiting-reply.md) · Builds on [`tasks-0001`](tasks-0001-prd-pinbox-mvp.md) to [`tasks-0004`](tasks-0004-prd-stats-value.md) (D1–D88 still apply unless changed below) · Design: Quadro, "Resumo da conversa — Aguardando resposta", Contatos, Configurações, Stats for nerds and both login artboards of https://claude.ai/code/artifact/cbeec7cf-d9a7-4356-ba30-f0de24150848 · Owner's spec (pt-BR): https://claude.ai/artifact/4d6FYZ9LHmmE2ozGSvE4Fh

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (AGENTS.md). Branch: `feat/awaiting-reply`, stacked on `feat/pinbox-v2` (#3).

Hard rules: Pinbox stays read-only (no new Google scope, nothing sent, no drafts), and the Gmail read-only and Calendar guard tests keep passing. Never store email text or the generated follow-up text: new tables hold counts, dates, flags, addresses and the short AI line `waitFor`, and `tests/guards/schema.test.ts` keeps passing (no field may start with `reply` or `response`). No secrets in commits. `pnpm eval` on a billed provider, and the real-Gmail run in 8.3, are yours to start.

## Relevant Files

### Schema and settings

- `prisma/schema.prisma`: `AWAITING_REPLY` in `NoteCategory`; `NUDGE` in `LlmCallPurpose`; new models `FollowUp` (req. 2, D97, D98) and `FollowUpNudge` (D96); `MessageMeta.isAutoReply` / `isBounce` (D100); `Settings.showAwaitingReply` and `followUpAfterBusinessDays`.
- `prisma/migrations/<timestamp>_v5_awaiting_reply/migration.sql` (new): the enum values, the two tables with indexes `(userId, outcome, dueAt)` and `(noteId)`, the columns, and a check that the wait is 2, 3, 5 or 7 (like `readWindowDays`).
- `tests/guards/schema.test.ts` (must pass unchanged), `tests/db/schema.db.test.ts`, `tests/db/v2-tables.db.test.ts`, `tests/db/disconnect.db.test.ts` (D1).
- `src/lib/settings.ts`, `src/server/settings/update.ts`, `src/server/queries/settings.ts`: the two fields, the allowed values, recomputing `dueAt` (D105); `showAwaitingReply` stays out of `CATEGORY_SWITCH_KEYS` (D13 exception).

### Detection and sync

- `src/server/gmail/first-sync.ts`: `METADATA_HEADERS` + `Auto-Submitted`, `X-Autoreply`, `X-Autorespond`, `Precedence`, `Content-Type` (req. 21).
- `src/server/gmail/parse.ts`: `isAutoReply` / `isBounce` per message (D100).
- `src/server/gmail/save-thread.ts`: the pre-filter instead of D10's `NOT_NEEDED` (req. 6–7); handing new messages of a thread with an open cycle to the cycle logic (D101).
- `src/server/gmail/history-sync.ts`: no logic change expected; tests for follow-ups, replies, auto-replies and bounces arriving by history.
- `src/server/awaiting/prefilter.ts` (new): `awaitingCandidate(thread, settings, userEmail)`: last visible message (D100), window, recipients (D94), no-reply addresses.
- `src/server/awaiting/cycle.ts` (new): open a cycle (D99), record a follow-up, an auto-reply, a bounce, a reply; recompute counts, `lastNudgeAt` and `dueAt` from the nudge rows (D96).
- `src/lib/business-days.ts` (new): `addBusinessDays`, `awaitingState(cycle, now, timeZone)` → Aguardando / Hora de cobrar / Não foi entregue, and "N dias" (D105).
- `src/server/analysis/process-thread.ts`: tells the prompt whether the last message is the user's; `AWAITING_REPLY` results open a cycle, write no `TimeSavedEntry` but move `coveredUntil` (req. 10); D106's deferred expiry; a reply on a cycle (D102).
- `src/server/analysis/thread-analysis.ts`: the category, `waitFor` (required for it, cut at 60, D110) and the recipient in the schema and `normalizeAnalysis()`.
- `src/server/analysis/classify-prompt.ts`, `prompts/classify-thread.v3.md` (new; v2 untouched), `src/server/prompts/loader.ts` (`classify-thread` → 3).
- `src/server/analysis/board-category.ts`: `AWAITING_REPLY` is never moved to Skipped by switches.
- `src/server/notes/lifecycle.ts`: `NO_ANSWER` after 30 days (D93); never expire `AWAITING_REPLY`; D106.
- `evals/classify-thread/cases.ts`, `run.ts`, `score.ts`, `eval.test.ts`: sent-email cases.
- Tests: `src/server/gmail/parse.test.ts`, `src/lib/business-days.test.ts` (new), `src/server/awaiting/*.test.ts` (new), `thread-analysis.test.ts`, `classify-prompt.test.ts`, `src/server/prompts/loader.test.ts`, `tests/db/process-thread.db.test.ts`, `tests/db/history-sync.db.test.ts`, `tests/db/first-sync.db.test.ts`, `tests/db/note-lifecycle.db.test.ts`, `tests/db/awaiting-cycle.db.test.ts` (new), `tests/fixtures/gmail-messages.ts`.

### Board, dialog and summary

- `src/server/queries/board.ts`: open cycles joined to notes; no window or `?dias=` for open Aguardando notes (req. 12); hidden when the switch is off; Resolvidos by `closedAt` (D103).
- `src/lib/board.ts`: the `aguardando` filter, "Todas" and its count (req. 26), sort by `dueAt` / `bouncedAt`.
- `src/lib/copy.ts`: filter order and label, tags, dates ("Enviado hoje/ontem/em dd/mm", "Cobrado …"), footer line, snackbars, empty state, Resolvidos tags.
- `src/components/board/AwaitingNote.tsx` (new) or a variant inside `Note.tsx`: the dashed card (req. 25); `BoardScreen.tsx`: the filter, the snackbars, the dialog.
- `src/components/board/NudgeDialog.tsx` (new), on `src/components/ui/Dialog.tsx`: "Cobrar resposta" (req. 27, D116).
- `src/server/awaiting/nudge-text.ts` (new) + `prompts/nudge-text.v1.md` (new) + an action in `src/app/(app)/quadro/actions.ts`: the text (D111), "Já cobrei por outro canal" and its undo.
- `src/server/queries/conversation.ts`: `gmailThreadUrl(id, email)` (D91).
- `src/lib/reject.ts`, `src/components/board/RejectDialog.tsx`: "Eu não esperava resposta" on these notes (req. 4).
- `src/server/notes/feedback.ts`: resolve, reject, reopen and undo for cycles (req. 16, 22, 23, D104).
- `src/server/analysis/daily-summary.ts`, `prompts/daily-summary.v2.md` (new): the Hora de cobrar count (req. 29).
- `src/app/(app)/quadro/page.tsx`, `src/components/board/DailySummaryCard.tsx`: "No seu quadro" counts "Todas".
- `src/server/boards/match.ts`, `src/server/queries/custom-board.ts`: Aguardando notes on custom boards (req. 30).
- Tests: `Note.test.tsx` / `AwaitingNote.test.tsx`, `NudgeDialog.test.tsx` (new), `BoardScreen.test.tsx`, `src/lib/board.test.ts`, `tests/db/board.db.test.ts`, `tests/db/feedback.db.test.ts`, `tests/db/daily-summary.db.test.ts`, `tests/db/match-thread.db.test.ts`, `tests/db/nudge-text.db.test.ts` (new).

### Conversation, Contacts, Settings

- `src/components/conversation/ConversationScreen.tsx`, `ConversationAside.tsx`, `src/server/queries/conversation.ts`: req. 31, D118.
- `src/server/contacts/status.ts`, `src/lib/contacts.ts`, `src/server/queries/contacts.ts`, `src/components/contacts/ContactsScreen.tsx`: the status, its place in the order, the filter, the link, D113.
- `src/components/settings/NoteKindsSection.tsx`, `SwitchRow.tsx`: the switch, the dashed swatch, the radio group, the subtitle (req. 33); `src/app/(app)/configuracoes/actions.ts`: switch on queues D112's analyses.
- Tests: `ConversationScreen.test.tsx`, `ConversationAside.test.tsx`, `tests/db/conversation.db.test.ts`, `status.test.ts`, `src/lib/contacts.test.ts`, `ContactsScreen.test.tsx`, `tests/db/contacts*.db.test.ts`, `NoteKindsSection.test.tsx`, `tests/db/settings.db.test.ts`.

### Stats, login, demo

- `src/lib/stats.ts`, `src/server/queries/stats.ts`: cycle counts, "Conversas que você fechou", trust and Rejeitados (req. 35–39, D107, D108).
- `src/components/stats/Overview.tsx` (fifth tile, grid `minmax(180px,1fr)`), `ClosedConversations.tsx` (new), `Rejections.tsx` (row and header line), `StatTile.tsx`.
- `src/components/auth/LandingView.tsx`: the third `CAN` item (req. 40).
- `src/demo/world.ts`, `views.ts`, `actions.ts`, `more-data.ts`, `DemoApp.tsx`: the three post-its, their cycles and Stats (req. 41).
- Tests: `src/lib/stats.test.ts`, `StatsScreen.test.tsx`, `tests/db/stats.db.test.ts`, `LandingView.test.tsx`, `src/demo/demo.test.ts`, `DemoApp.test.tsx`.

## Decisions (Open Questions, gaps, and changes to D1–D88)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### Open Questions in the PRD (defaults kept)

| #   | Question | Decision |
| --- | --- | --- |
| D89 | Wait before "Hora de cobrar" (OQ 1) | **3 business days** by default, as the PRD says. The allowed values (2, 3, 5 and 7) live in one constant, `FOLLOW_UP_DAYS`. |
| D90 | Copy and open the thread, or write a new email (OQ 2) | **Copy and open the thread**, as the PRD says, so the follow-up stays in the thread and the sync can recognize it (req. 14). |
| D91 | The Gmail address (OQ 3) | **One builder, `gmailThreadUrl(gmailThreadId, accountEmail)`, with an ordered list of candidate formats.** The PRD's form `/mail/u/{email}/#all/{id}` is risky: a secondhand report says that from about April 2026 Gmail stopped opening a thread when an address sits in `/u/` with a fragment. Google never documented the address form, and only the numeric index `/u/0/` is known to keep working. The candidates, tried in this order in the manual check: **(a)** `https://mail.google.com/mail/?authuser={email}#all/{id}`, **(b)** `https://mail.google.com/mail/u/{email}/#all/{id}` (the PRD's), **(c)** `https://mail.google.com/mail/u/0/#all/{id}` (today's link; opens the browser's first account). We ship the first one that passes. **How it's tested:** unit tests check the exact string, encoding of the address and id, and that the read-only guard still passes (it exempts only `mail.google.com/mail/`). In 8.x, in **your** browser, signed in to two Google accounts with the connected one **not** first, you open one link per candidate and say which open the right account and the right thread. I can't do that step: the browser pane stays signed out and I don't sign in for you. The conversation page's "Abrir no Gmail" link (today `/u/0/`) uses the same builder, so it opens the connected account too. |
| D92 | "Todas" shows only Hora de cobrar (OQ 4) | Kept: Hora de cobrar and Não foi entregue only. Waiting post-its stay in their filter. |
| D93 | The 30-day exit (OQ 5) | Kept: 30 calendar days after `max(sentAt, lastNudgeAt)` with no reply, the daily lifecycle job closes the cycle as `NO_ANSWER` (req. 17). One constant, `NO_ANSWER_DAYS`. |
| D94 | 10 recipients (OQ 6) | Kept: To + Cc of the user's last message, without the user's own address, at most 10. One constant, `AWAITING_MAX_RECIPIENTS`. |
| D95 | Repeated numbers in Stats (OQ 7) | Kept as in the PRD and the design ("N já responderam"). **Review point:** say if the tile should read "N cobrados" instead. |

### Gaps the PRD leaves open

| #   | Question | Decision |
| --- | --- | --- |
| D96 | Counting each follow-up for "Cobranças que funcionaram" (req. 36) | `FollowUp` keeps only counts and the last date, which can't tell which follow-up got a reply. So a small table **`FollowUpNudge`** gets one row per follow-up: `id`, `followUpId` (cascades), `at`, `offChannel`. It holds dates and a flag only, no text. The PRD's `nudgesInThread`, `nudgesOffChannel` and `lastNudgeAt` stay on `FollowUp`, recomputed from the rows in the same transaction. A follow-up **worked** when the reply came within 7 days of it and no other follow-up came in between, so each reply counts once. "Feitas no período" = rows whose `at` falls in the period. A follow-up younger than 7 days with no reply yet counts as made and not (yet) worked; accepted. "DESFAZER" for "Já cobrei por outro canal" deletes its row. |
| D97 | Bounce time (req. 20, 26: Não foi entregue sorts "by the bounce time") | `FollowUp.bouncedAt`, nullable. The `BOUNCED` outcome stays the PRD's. "Open" in this list means outcome `OPEN` or `BOUNCED`, both on a note with status `OPEN`; a note has at most one such cycle, checked in code and by a DB test (Prisma has no partial unique index). |
| D98 | The recipient (req. 2, 8) | `recipientName`, `recipientCompany` and `recipientEmail`, the way notes store their sender today; initials are computed when read. Email = the first To address that isn't the user's. Name and company come from the AI's "Recipient" field; when it's missing, the header display name and D16's domain rule. The email links the post-it to Contacts (req. 32). |
| D99 | Where a cycle starts when the user wrote several times in a row (first sync, req. 24) | The cycle starts at the **first** message of the user's last unbroken run of messages: that is `sentAt`. Each later message in the run is a follow-up in the thread (`nudgesInThread`, a nudge row, and `lastNudgeAt` = the last one). |
| D100 | Auto-replies and bounces (req. 7, 19–21) | The new headers (req. 21) are read in `parseMessage` and **not stored**: each message stores two booleans, `MessageMeta.isAutoReply` and `MessageMeta.isBounce`. Bounces are also recognized by the top-level MIME type, `multipart/report` with `report-type=delivery-status`. When the pre-filter looks for "the last visible message", automatic replies and bounces are skipped, since they aren't replies. A thread whose user email already got an out-of-office still enters (with `autoReplyAt`), and one that already bounced enters as Não foi entregue. |
| D101 | What the sync does with new messages on a thread with an open cycle (req. 14, 18–20) | Header and sender checks only, no AI call. A user message is a follow-up: it updates the cycle and **doesn't queue an analysis**, so the post-it stays as it was (title, `waitFor`). An auto-reply sets `autoReplyAt`, and a bounce sets `BOUNCED` and `bouncedAt`; neither queues an analysis. A message from anyone else is a reply: `ANSWERED`, then the normal analysis (req. 18). After a bounce, the user's next message goes through the normal analysis, and a new `AWAITING_REPLY` result opens a new cycle (req. 20). |
| D102 | A reply whose analysis gives no board category (req. 18) | The note keeps category `AWAITING_REPLY`, its title and its summary, and gets status `DONE`; the tag reads "Respondido". The analysis's other fields (events, contacts) apply as usual. When the analysis gives a board category, the note takes it with the new text, and the cycle stays `ANSWERED`. |
| D103 | Resolvidos and the reading window for these post-its (D31, req. 12) | Open ones ignore the window (req. 12). In Resolvidos, the window counts from the cycle's `closedAt` (or `answeredAt`), not from the thread's last message. Otherwise a "Sem resposta" post-it, closed 30 days after the last send, would never show. |
| D104 | Reopening a "Respondido" post-it (req. 22: "the normal reopen applies") | With nothing left to wait for, it reopens as a **Para saber** note. Its category becomes `GOOD_TO_KNOW`, and the cycle stays `ANSWERED` for Stats. **Review point.** |
| D105 | Business days (req. 13) | `addBusinessDays(start, n, timeZone)` in `src/lib/business-days.ts`. It steps local days, skipping Saturday and Sunday, and keeps the local wall-clock time, so Friday 18:00 + 3 is Wednesday 18:00 and Saturday 10:00 + 1 is Monday 10:00. "N dias" in the tag = local calendar days between `max(sentAt, lastNudgeAt)` and today. Changing the setting recomputes `dueAt` for every open cycle in the settings action's transaction. |
| D106 | Needs reply vs. `AWAITING_REPLY` (req. 9, D11) | When the user's reply on a Needs reply thread passes the pre-filter, D11's expiry waits for the analysis. An `AWAITING_REPLY` result turns the note into that category and opens a cycle. Any other result applies D11 as today. With the switch off, D11 applies as before. |
| D107 | Time entries of a note that is now `AWAITING_REPLY` (req. 10, D75) | They keep counting in Time, as req. 10 says. Stats reads the note's **current** category (D75), and there is no Aguardando slice, so in the pie and the chart these entries count under **Precisa responder**: D106 is the usual way a note with entries becomes `AWAITING_REPLY`. The four Coverage tiles leave these notes out (req. 35). **Review point.** |
| D108 | "created" without double counting (req. 38, D81) | D81's note count leaves out notes whose current category is `AWAITING_REPLY`, and the cycles started in the period are added instead. "Started" includes rejected cycles, so the Rejeitados row matches the design: 1 of 11 + 1 = "8,3% · 1 de 12". |
| D109 | "de N lidos" in the Time block | Aguardando analyses write no entries, so they aren't in "lidos". The design agrees (998 in 7 days). No change. |
| D110 | `waitFor` longer than 60 characters | `normalizeAnalysis()` cuts it at the last word before 60 and adds "…", instead of failing the answer and paying for a retry. |
| D111 | The follow-up text: where the message comes from (req. 27) | A server action, run when the dialog opens: it re-reads the thread with `threads.get` (read-only), cleans the user's last message as `process-thread` does, under `MESSAGE_TOKEN_CAP`, and calls `generateJson` with `nudge-text.v1` and the schema `{ text }`. Its `LlmCall` has purpose `NUDGE`, with counts and timings only. The text goes back to the browser and is never stored or logged; a test checks that nothing else is written. The demo uses the design's three fixed texts. |
| D112 | Switching back on (req. 34) | One analysis is queued for each thread whose last visible message (D100) is the user's, inside the saved window, with no open cycle and not `REJECTED`. While the switch is off, the sync still records follow-ups, replies, auto-replies and bounces on existing cycles (no AI), so turning it back on shows the true state. |
| D113 | Contacts and the window (D40, req. 32) | The recipient of an open Aguardando post-it appears in Contacts even when the thread is outside the window, by the same exemption as req. 12. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

| #   | Design | Decision |
| --- | --- | --- |
| D114 | Lena's date reads "Enviado há 1 dia" | The PRD's "Enviado hoje / ontem / em dd/mm": Lena reads "Enviado ontem". |
| D115 | Snackbars close after 6 s | 3 s, the current rule (D45) and PRD req. 28. |
| D116 | The dialog's primary action is a `disabled` button, then an `<a target=_blank>` | One `<button>` with `aria-disabled` while the text loads, so it stays in the tab order (PRD §6). Its click copies the text, then opens the tab with `window.open`. |
| D117 | Dialog buttons 48 px tall, 15 px; Settings radios and the board filters 40 px | Dialog buttons as in the design. The new radios get 44 px targets, as PRD §6 requires. The filter row stays as it is today. |
| D118 | Conversation page: "· cobrado 1 vez (fora do e-mail) hoje" after a follow-up, and extra sections ("Em resumo", "Como a conversa foi", "Pessoas nesta conversa", three reasons) | The page keeps its current sections and adds what req. 31 lists. After a follow-up the line reads "Você enviou em dd/mm · sem resposta há N dias · cobrado N vez(es)", plus " (fora do e-mail)" when any follow-up was off-channel. The reasons come from rules, with no AI call: "Você fez uma pergunta direta e ninguém respondeu" (always), "Já passou o prazo de espera de N dias úteis" (in Hora de cobrar), "Resposta automática em dd/mm" (when set) and "O e-mail não foi entregue" (bounced). The design's third reason needs another thread, so it's left out. |
| D119 | Contacts column header "Assunto em aberto"; Acme's subject isn't a link | Use the column header the page has today. Every open-topic cell links to its thread, Acme's included. |
| D120 | Settings: the switch is the last row, after "Newsletters e promoções" | As in the design. |
| D121 | Login: the CAN item is lowercase inside one " · " line | Follow the page's current markup: the item is written the way the other two `CAN` items are written today. |
| D122 | The design's Stats samples mix periods ("71%" is the 30-day value) | No code consequence; the demo follows the rules (as in D83), not the sample numbers. |

### Changes to D1–D88

| #   | What v5 changes |
| --- | --- |
| D1  | **Extended:** "Desconectar Gmail" also deletes `FollowUp` and `FollowUpNudge` rows (cascade from the user and the note). |
| D10 | **Changed** (req. 6–7): threads where every message is the user's are analyzed when they pass the pre-filter. Failing threads make no AI call, as before. |
| D11 | **Changed** (req. 9, D106): an `AWAITING_REPLY` result wins over the expiry. The lifecycle never expires an `AWAITING_REPLY` note. |
| D13 | **Exception** (req. 34): switching Aguardando off moves nothing to Ignorados; the post-its are hidden by the query, and come back when it's switched on (D112). |
| D21 | **Extended:** the lifecycle also closes cycles as `NO_ANSWER` (D93) and never ages out `AWAITING_REPLY` notes. |
| D23 / D24 | **Extended:** a filter `aguardando` (`?filtro=aguardando`) after Para saber. "Todas" and "No seu quadro" count only Hora de cobrar and Não foi entregue. |
| D26 | **Extended:** "Aguardando resposta" sits between "Precisa de ação" and "Sem contato". |
| D31 / D37 / D40 | **Exception:** open Aguardando post-its ignore the window and `?dias=` (req. 12, D103, D113). |
| D36 / D85 | **Extended:** resolving an Aguardando post-it shows "Encerrado. Movido para Resolvidos." (one line, no time). |
| D44 | **Extended:** `LlmCall.purpose` gains `NUDGE`. |
| D75 / D81 | **Changed:** D107 and D108. |

## Tasks

- [x] 1.0 Schema and settings
  - [x] 1.1 `schema.prisma`: `AWAITING_REPLY`, `NUDGE`, `FollowUp` (req. 2 + `bouncedAt` D97 + recipient fields D98), `FollowUpNudge` (D96), `MessageMeta.isAutoReply` / `isBounce` (D100), the two `Settings` fields. Migration with `prisma migrate dev`, plus the 2/3/5/7 check. Every exhaustive `switch` / `Record<NoteCategory, …>` the new enum value breaks gets a placeholder that keeps today's behavior, so the build stays green.
    - Done: `NoteCategory.AWAITING_REPLY`, `LlmCallPurpose.NUDGE`, `FollowUp` (`follow_ups`: the PRD's fields plus `bouncedAt` and `recipientName/Company/Email`; outcome enum `FollowUpOutcome`; cascades from the user, the note and the thread; indexes `(userId, outcome, dueAt)` and `(noteId)`), `FollowUpNudge` (`follow_up_nudges`: `at`, `offChannel`; index `(followUpId, at)`), `MessageMeta.isAutoReply/isBounce`, `Settings.showAwaitingReply` (true) and `followUpAfterBusinessDays` (3). Migration `20261212203546_v5_awaiting_reply` with the check `settings_follow_up_after_business_days_check` (2, 3, 5, 7), applied to the dev database. `BoardCategory` stays the four incoming kinds (`Exclude<NoteCategory, "SKIPPED" | "AWAITING_REPLY">`), with `isBoardCategory` and `agendaCategory` in `copy.ts`, so every map keyed by it keeps working. Rules already final: `boardCategory()` never sends `AWAITING_REPLY` to Skipped (req. 34); the four Coverage tiles and D81's `created` leave it out (req. 35, D108); its old time entries count under Precisa responder in the pie (D107). Placeholders until their task: its rejections count only in the totals (6.4), and `thread-analysis.test.ts`'s enum check leaves it out until classifier v3 (2.4).
    - Tests: typecheck, lint, unit + ui (1481), db (268), `pnpm build`.
    - Relevant files: `prisma/schema.prisma`, `prisma/migrations/20261212203546_v5_awaiting_reply/migration.sql`, `src/lib/copy.ts`, `src/lib/time-saved.ts`, `src/lib/stats.ts`, `src/server/analysis/board-category.ts`, `src/server/queries/agenda.ts`, `src/demo/views.ts`, `src/components/board/Note.tsx`, `src/components/stats/Rejections.tsx`, `src/server/analysis/thread-analysis.test.ts`.
  - [x] 1.2 Guards and DB tests: the schema guard passes unchanged (no text beyond `waitFor` and the recipient's name, company and email); cycles and nudges go with their note, thread and user, and "Desconectar Gmail" leaves none (D1); the wait check rejects 4.
    - Done: the schema guard passes unchanged. New `tests/db/v5-tables.db.test.ts` (6): a cycle starts open with no follow-ups; its nudges keep their order and go with it; cycles go with their note, thread (D20) and user, and only theirs; Settings defaults; the check accepts 2, 3, 5 and 7 and refuses 0, 4 and 30; the message flags default to false. `disconnect.db.test.ts` seeds a cycle with one nudge per user: "Desconectar Gmail" leaves none and the other user's stay (D1); `delete-data.ts` needed no change (they cascade from the thread). `schema.db.test.ts` checks the two new defaults.
    - Tests: `tests/db/v5-tables.db.test.ts`, `tests/db/disconnect.db.test.ts`, `tests/db/schema.db.test.ts`, the guards.
    - Relevant files: `tests/db/v5-tables.db.test.ts`, `tests/db/disconnect.db.test.ts`, `tests/db/schema.db.test.ts`.
  - [x] 1.3 Settings plumbing: `settingsPatchSchema`, `DEFAULT_SETTINGS`, `getSettingsView`, `updateSettings` (accepts the two fields; `showAwaitingReply` outside `CATEGORY_SWITCH_KEYS`). No UI yet. Unit and DB tests.
    - Done: `src/lib/awaiting.ts` holds the feature's numbers (`FOLLOW_UP_DAYS`, `DEFAULT_FOLLOW_UP_DAYS`, `NO_ANSWER_DAYS`, `AWAITING_MAX_RECIPIENTS`, `WAIT_FOR_MAX_CHARS`). `settingsPatchSchema` accepts `showAwaitingReply` and `followUpAfterBusinessDays` (2, 3, 5, 7 only); `SettingsView`, `DEFAULT_SETTINGS` and `getSettingsView` carry them (an unexpected stored value falls back to 3). `showAwaitingReply` isn't in `CATEGORY_SWITCH_KEYS`, so it moves no note. Recomputing `dueAt` and queuing analyses on "switch on" come in 3.5.
    - Tests: `src/lib/settings.test.ts`, `src/lib/awaiting.test.ts` (new), `tests/db/settings.db.test.ts` (+1: saved, moves nothing, another switch's D13 pass leaves the note alone, 4 refused). Typecheck, lint, unit + ui (1482), db (275), `pnpm build`.
    - Relevant files: `src/lib/awaiting.ts`, `src/lib/settings.ts`, `src/server/queries/settings.ts`, tests.

- [x] 2.0 Detection
  - [x] 2.1 `src/lib/business-days.ts` (D105): `addBusinessDays` across weekends, midnight and time zones (São Paulo, Tokyo, a DST zone), the Friday 18:00 example, and "N dias" for the tag.
    - Done: `addBusinessDays(start, n, timeZone)` steps local days on the zone's wall clock (via `zoneOffset`, moved with `zonedToUtc` from `calendar/events.ts` to `src/lib/zoned-time.ts`), skips Saturday and Sunday, keeps the local time and milliseconds; `calendarDaysSince` gives the tag's "N dias". `src/lib/awaiting.ts` adds `waitingSince`, `dueAtFor` and `awaitingState` (BOUNCED → UNDELIVERED, then `now >= dueAt` → DUE). Tests: Friday 18:00 + 3, in-week, weekend start, São Paulo vs Tokyo weekday, a New York DST change.
  - [x] 2.2 `parse.ts` + `METADATA_HEADERS`: `isAutoReply` (four headers, then the subject fallback) and `isBounce` (`mailer-daemon@` / `postmaster@`, `multipart/report; report-type=delivery-status`), saved on `MessageMeta` by `saveThread` (D100). Fixtures and unit tests.
    - Done: `isAutoReplyMessage` (`Auto-Submitted: auto-replied…`, `X-Autoreply`, `X-Autorespond`, `Precedence: auto_reply`, then a subject starting with Resposta automática / Automatic reply / Out of office / Ausente) and `isBounceMessage` (`mailer-daemon@` / `postmaster@`, or top-level `multipart/report; report-type=delivery-status`), never for the user's own messages; a bounce isn't also an auto-reply. `METADATA_HEADERS` asks for the five headers, which are read and not stored. Fixtures `outOfOffice`, `outOfOfficeBySubject`, `gmailBounce`, `reportBounce`; a DB test checks `saveThread` stores the two flags.
  - [x] 2.3 The pre-filter (req. 7, D94, D100) in `src/server/awaiting/prefilter.ts`, called by `saveThread` in place of D10's `NOT_NEEDED` (D10 change). Unit tests for each condition, and a DB test that a thread failing it makes **no** LLM call (no `LlmCall` row, gateway never called).
    - Done: `awaitingCandidate(messages, settings, userEmail, now)` with a reason per refusal (switch off, last real message not the user's, outside the saved window, no recipient, only no-reply addresses via the Contacts rule `isNoReply`, more than 10 recipients). `lastRealMessage` skips auto-replies and bounces (D100). `saveThread` runs it for threads of only the user's messages: they're `PENDING` when it passes and `NOT_NEEDED` otherwise. DB tests: each refusal leaves the thread `NOT_NEEDED`, and process-thread then makes no Gmail fetch, no gateway call and no `LlmCall` row.
  - [x] 2.4 Classifier v3: `prompts/classify-thread.v3.md` (v2 untouched) with "the last message is the user's" as a prompt variable, the `AWAITING_REPLY` rules and its four fields; `threadAnalysisSchema` / `normalizeAnalysis()` gain the category, `waitFor` (required, D110) and the recipient; `PROMPT_VERSIONS` → 3. A non-user last message can't return `AWAITING_REPLY` (schema refuses it; retried as today).
    - Done: `prompts/classify-thread.v3.md` (v2 untouched) adds the "Emails the user sent" section with `{{last_message}}`, the closings/info/forward exclusions and the `wait_for` / `recipient` fields. `analysisSchema(awaitingAllowed)` leaves `awaiting_reply` out of the enum (and the JSON Schema the provider gets) when the pre-filter says no, so such an answer is invalid and retried; `threadAnalysisSchema` = the full one. `wait_for` accepts up to 120 and `normalizeAnalysis` cuts it at a whole word before 60 with "…" (D110); both fields are cleared for other categories. `buildClassifyPrompt` passes `last_message` only to templates that use it, so v1 and v2 still render. `PROMPT_VERSIONS` classify-thread → 3. The enum-mapping test now covers every `NoteCategory`.
  - [x] 2.5 `process-thread`: an `AWAITING_REPLY` result opens a cycle (D99, `dueAt` from D105), writes no `TimeSavedEntry` and still moves `coveredUntil` (req. 10); a Needs reply note whose user reply returns `AWAITING_REPLY` becomes that category, and D106 defers the expiry. DB tests for each, plus "entries written before keep counting".
    - Done: `src/server/awaiting/cycle.ts`: `cycleFacts` (the start of the user's last run, later sends as follow-ups, `autoReplyAt` / `bouncedAt` after the start, the recipient per D98), `openCycle` (refreshes the note's open cycle in place when it's the same send, keeping off-channel follow-ups; otherwise closes the old one with `closedAt` and creates a new one) and `recountCycle` (counts, `lastNudgeAt`, `dueAt` from the nudge rows, D96). `OPEN_CYCLE` = outcome `OPEN`/`BOUNCED` and `closedAt` null. process-thread runs the pre-filter on the full thread, opens the cycle and reopens the note (not a rejected one), skips the time entry but moves `coveredUntil`. D106: with the switch on, the lifecycle's Needs reply rule waits while the thread is `PENDING`, and the job handler queues the lifecycle after a `NEEDS_REPLY` result. DB tests for the cycle fields and `dueAt`, follow-ups in a run, an out-of-office then a bounce, the recipient fallback, a Needs reply note turning Aguardando with its earlier entry kept, and a refused `awaiting_reply` being retried.
  - [x] 2.6 Evals: sent-email cases in `evals/classify-thread/cases.ts` (thanks, "combinado", info only, forward with no question, invitation, proposal, invoice, application, question), scored like the others. `eval.test.ts` runs offline. Running `pnpm eval` on a provider is yours to start.
    - Done: nine sent-email cases (question, proposal, invoice, application, invitation → `awaiting_reply`; thanks, "combinado", info only, forward → `skipped`/`other`). The runner tells the prompt and the schema what the pre-filter would (`awaitingAllowedFor`, 30-day window), and the report gets an `awaiting_reply` row. `eval.test.ts` checks the pre-filter agrees with each case's last message. `pnpm eval --dry-run` gives 35/35. Running `pnpm eval` on a provider is yours to start.

- [x] 3.0 Sync and lifecycle
  - [x] 3.1 `src/server/awaiting/cycle.ts` + `saveThread` (D101): a user message is a follow-up (nudge row, counts, `lastNudgeAt`, `dueAt`; no analysis); an auto-reply sets `autoReplyAt`; a bounce sets `BOUNCED` and `bouncedAt`; anyone else's message is a reply (`ANSWERED`, `answeredAt`, then the normal analysis). Any recipient's answer counts. DB tests by first sync and by history sync.
    - Done: `recordNewMessages` in `cycle.ts`; `saveThread` finds the thread's open cycle (on an open note) and hands it the messages it hadn't stored yet that came after `sentAt`. A follow-up adds a nudge row and recounts (counts, `lastNudgeAt`, `dueAt`); an out-of-office sets `autoReplyAt`; a bounce sets `BOUNCED`/`bouncedAt`; none of these queues an analysis or touches the note, also with the switch off (D112). Anyone else's message sets `ANSWERED`/`answeredAt` and queues the normal analysis; so does the user's message after a bounce. An open cycle with nothing new (a label change) isn't analyzed again. `cycleFacts`: a bounce before the user's last run ends it, so a resend starts a new cycle. First sync, history sync and process-thread now pass their own clock to `saveThread`. DB tests by `saveThread`, by history sync (follow-up, nothing queued) and by first sync (a sent email inside the window is queued, one outside isn't).
  - [x] 3.2 The reply's analysis (req. 18, D102): a board category takes over; anything else sets the note `DONE` with "Respondido". After a bounce, the user's next message opens a new cycle through the analysis (req. 20).
    - Done: in process-thread, a reply whose analysis gives a board category takes the note over (the cycle stays `ANSWERED`); otherwise (D102) the note keeps `AWAITING_REPLY`, its title and summary, and goes `DONE` ("Respondido"), with the AI's category in `llmCategory`. After a bounce, the user's resend is analyzed and `openCycle` closes the bounced cycle (`closedAt`) and opens a new one. DB tests for each.
  - [x] 3.3 Lifecycle job: `NO_ANSWER` after 30 days (D93); `AWAITING_REPLY` notes never expire by the other rules (req. 9, 12). DB tests, including "a follow-up on day 29 resets the 30 days".
    - Done: `noAnswerRule` / `closeUnanswered` in the lifecycle: an `OPEN` cycle on an open note whose `max(sentAt, lastNudgeAt)` is more than 30 days old becomes `NO_ANSWER` with `closedAt`, and its note `DONE`. Bounced and answered cycles are left alone. `LifecycleResult` gains `noAnswer`. The other rules never match `AWAITING_REPLY` (they're by category). DB tests, including a follow-up resetting the 30 days.
  - [x] 3.4 Reopen and undo (req. 22, D104) in `feedback.ts`: `CLOSED_BY_USER` and `NO_ANSWER` reopen to `OPEN` with `dueAt` from the last send; "Respondido" reopens as Para saber; rejecting sets `REJECTED` (D41 holds), and its 10-minute undo restores `OPEN` or `BOUNCED`. DB tests.
    - Done: `markDone` closes the open cycle as `CLOSED_BY_USER`, `rejectNote` as `REJECTED`; their undo puts back `OPEN`, or `BOUNCED` when `bouncedAt` is set, only if that click is still what closed it. `reopenNote` on an Aguardando note: `CLOSED_BY_USER` / `NO_ANSWER` → open again with `dueAt` recounted from the last send (and `BOUNCED` if it had bounced); `ANSWERED` (or no cycle) → `GOOD_TO_KNOW` (D104); the event keeps category `AWAITING_REPLY`. DB tests.
  - [x] 3.5 The window exemption (req. 12, D103) in the board query, and the settings action: changing the wait recomputes `dueAt` (D105); switching off hides, switching on queues D112's analyses. DB tests for off, on, and "nothing goes to Ignorados".
    - Done: `windowFilter` in the board query: open Aguardando post-its ignore the window; resolved ones count it from the cycle's `closedAt` or `answeredAt` (D103); with the switch off they're all hidden. `updateSettings` recomputes every open cycle's `dueAt` when the wait or the time zone changes (`recomputeDueDates`, one transaction) and reports `awaitingSwitchedOn`; the action then marks D112's threads `PENDING` (`markAwaitingCandidates`: last real message the user's, inside the saved window, no open cycle, no rejected note, passing the pre-filter) and queues analyze-pending. Found and fixed: `applyCategorySwitches` no longer moves `AWAITING_REPLY` notes, and places a D104 note (AI said awaiting) as Para saber. Custom boards still pass no switch; 4.x does. DB tests in `tests/db/awaiting-settings.db.test.ts`.

- [ ] 4.0 Board
  - [ ] 4.1 The card (req. 25): dashed white card, three tags, the date line (D114), title link, summary, strip with hourglass and "Aguardando: …", "Resposta automática em dd/mm", the "Cobrar" button by state (`aria-haspopup="dialog"`), footer with initials, "Para …", the count line ("· cobrado N vez(es)", "(fora do e-mail)"), check ("Não preciso mais da resposta") and thumbs-down. Resolvidos: tags "Encerrado por você", "Sem resposta", "Respondido", no Cobrar. Unit and axe tests.
  - [ ] 4.2 Filters and counts (req. 26): "Aguardando · N" after Para saber (hidden when off), "Todas" shows only Hora de cobrar and Não foi entregue sorted by `dueAt` / `bouncedAt`, "No seu quadro" counts "Todas", the empty state. `board.test.ts`, `BoardScreen.test.tsx`, `board.db.test.ts`.
  - [ ] 4.3 The follow-up text (D111): `prompts/nudge-text.v1.md`, `src/server/awaiting/nudge-text.ts` and its server action (read the Server Actions guide in `node_modules/next/dist/docs/` first). DB tests: one `LlmCall` with purpose `NUDGE` and no text anywhere, an error when no AI is connected, `threads.get` only (read-only guard).
  - [ ] 4.4 `NudgeDialog` (req. 27, D116, D117): "Escrevendo a cobrança…" in an `aria-live` box, "Copiar e abrir no Gmail" (copy in the click, then `window.open` with `gmailThreadUrl`, D91), the copy-failure fallback, the AI-error state with "Abrir no Gmail", "Já cobrei por outro canal" with its snackbar and DESFAZER, focus trapped and returned, Escape. Tests for each state, the clipboard mocked.
  - [ ] 4.5 Check and reject (req. 4, 28): "Encerrado. Movido para Resolvidos." with DESFAZER; "Eu não esperava resposta" as the first reason on these notes, saved as `WRONG_CATEGORY`.
  - [ ] 4.6 Daily summary v2 (req. 29): `prompts/daily-summary.v2.md` gets the Hora de cobrar count only (no names, no text); `PROMPT_VERSIONS` → 2. DB test of the variables passed.
  - [ ] 4.7 Custom boards (req. 30): Aguardando notes are matched by the same rule; DB test.

- [ ] 5.0 Conversation, Contacts, Settings
  - [ ] 5.1 Conversation page (req. 31, D118): tag, dashed box with "Você enviou em …", "Aguardando: …", the Cobrar button and dialog, "O que você pediu", the rule-based reasons. `gmailThreadUrl(id, email)` here too (D91). Tests + axe.
  - [ ] 5.2 Contacts (req. 32, D113): "Aguardando resposta" status between "Precisa de ação" and "Sem contato" (white chip, 1 px black border), its filter and count, the open-topic link. Unit, UI and DB tests.
  - [ ] 5.3 Settings (req. 33–34, D117, D120): the switch with its dashed swatch and text, the radio group "Avisar para cobrar depois de" (44 px targets) only while on, the new subtitle, autosave. Tests + axe.

- [ ] 6.0 Stats
  - [ ] 6.1 Queries and summaries (req. 35–39, D96, D107, D108): cycles started, answered, closed, nudges made and nudges that worked, mean answer time; the four tiles without `AWAITING_REPLY`; "created" with cycles; Rejeitados row = rejections ÷ cycles started. DB tests for each formula and the low-data cases, and the SQL = TypeScript comparison extended.
  - [ ] 6.2 Coverage: the fifth tile (black square, hidden when off), the grid at `minmax(180px,1fr)`, the resolved line counting `ANSWERED` and `CLOSED_BY_USER`.
  - [ ] 6.3 "Conversas que você fechou" (req. 36): heading, subtitle, three tiles, "3 de 4" under 5 follow-ups, "—" with no answers.
  - [ ] 6.4 Trust and the board's 7-day line use the new "created"; the Rejeitados matrix row "Aguardando" and the header's second line.

- [ ] 7.0 Login and demo
  - [ ] 7.1 `LandingView` `CAN`: the third item (req. 40, D121). Test.
  - [ ] 7.2 Demo (req. 41): Tomás, Lena and Acme with their cycles (dates relative to the demo's "today"), the three fixed texts, "Copiar e abrir no Gmail" shows only the snackbar, off-channel, check, reject and their undo in `localStorage`, Stats from the rules (D83). `demo.test.ts`.

- [ ] 8.0 Final checks
  - [ ] 8.1 Accessibility: axe on the board (each state and filter), the dialog (loading, ready, error), the conversation page, Contacts and Settings; keyboard pass in the browser pane on the demo.
  - [ ] 8.2 Copy check: every quoted pt-BR string in the PRD appears in the code, by a script as in v4.
  - [ ] 8.3 Real Gmail run (needs you): the Gmail link check of D91, then send an email that asks something, see it enter, wait or shorten the wait to 2 days, follow up from the thread, get a reply, and check each step on the board. I watch the worker logs and the database counts; you send the emails and open the links.
  - [ ] 8.4 Full run: typecheck, lint, unit + ui, db, `pnpm build`, the guard tests; `design-changes.md` notes for the design differences (D114–D121).
