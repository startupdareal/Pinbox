# Tasks: Pinbox v6 — Admin area: business indicators and user support

Source: [`0006-prd-admin.md`](0006-prd-admin.md) · Builds on [`tasks-0001`](tasks-0001-prd-pinbox-mvp.md) to [`tasks-0005`](tasks-0005-prd-awaiting-reply.md) (D1–D122 still apply unless changed below) · Design: the artboards "Admin — Indicadores" (`project/AdminKpis.dc.html`) and "Admin — Usuários" (`project/AdminUsers.dc.html`) of https://claude.ai/code/artifact/cbeec7cf-d9a7-4356-ba30-f0de24150848

How we work: one sub-task at a time. After each one: run the tests and `pnpm build`, check it off here with a "Done:" note, stop and report. Commit when a parent task is complete. Before using a Next.js API, read its guide in `node_modules/next/dist/docs/` (AGENTS.md). Branch: `feat/admin`, stacked on `feat/awaiting-reply` (PRD 0005 is built there; only its manual run, 8.3, waits for Wednesday 16/12).

Hard rules:
- `/admin` shows **aggregates only**, and any breakdown over fewer than 10 people is hidden (req. 10).
- **Nothing that comes from a user's Gmail is ever shown to staff** (Google's Limited Use): no note title, summary, `waitFor`, subject, contact, address of a correspondent, calendar event, prompt or AI output. A guard test checks it (6.1).
- No third-party analytics and no tracking cookies. Never store raw IPs: the access log keeps them truncated, funnel events keep none.
- Pinbox stays read-only: no new Google scope. The Gmail read-only, Calendar and schema guard tests keep passing.
- No secrets in commits. New secrets go in `.env.local` with a placeholder in `.env.example`.

**PRD 0005 status (req. 22).** PRD 0005 is built on the branch this one stacks on, so the North Star counts answered follow-ups and "Aguardando respondidos" / "Tempo de resposta" show real numbers. The "—" fallback of req. 22 is still built (a cycle count of 0 shows "—"), so the page works on a database with no cycles.

## Relevant Files

### Access and data (tasks 1–2)

- `prisma/schema.prisma`: new models `StaffMember`, `AdminAccessLog`, `UserActivityDay`, `FunnelEvent`, `GoogleGrant` (D131), `GmailApiMinute` (D146); enums `StaffRole`, `AdminAction`, `FunnelEventName`; new columns `User.lastSeenAt` (D135), `GoogleAccount.statusChangedAt` and `lastSyncErrorAt` (D131, D153), `Thread.analyzedAt` (D147).
- `prisma/migrations/<timestamp>_v6_admin/migration.sql` (new): the tables, indexes `(name, at)`, `(userId, day)`, `(staffUserId, at)`, `(minute)`.
- `tests/guards/schema.test.ts` (must pass unchanged), `tests/db/schema.db.test.ts`, `tests/db/v6-tables.db.test.ts` (new).
- `src/env.ts`, `.env.example`, `scripts/gen-secrets.mjs`: `GOOGLE_USER_CAP` (default 100), `GOOGLE_OAUTH_STATUS` (`testing` | `production`, default `testing`), `GOOGLE_GRANT_SALT` (new secret).
- `scripts/admin-grant.ts` (new) and `package.json` (`admin:grant`): `pnpm admin:grant <email> <ADMIN|SUPPORT>`, plus `--remove` (D162).
- `scripts/backfill-google-grants.ts` (new): one `GoogleGrant` per existing Google account (D131).
- `src/server/admin/staff.ts` (new): `getStaff(userId)`, `requireStaff(role?)` → `notFound()` for non-staff (D129).
- `src/server/admin/access-log.ts` (new): `logAccess(staff, action, targetUserId?, ip)`, `truncateIp()` (/24, /48).
- `src/proxy.ts`: the `/admin` branch (D129); `src/proxy.test.ts`.
- `src/server/activity/record.ts` (new): `recordActivity(userId)` (D135), called from `src/server/auth/session.ts`.
- `src/server/funnel/events.ts` (new): `recordFunnelEvent`, the once-per-user server events (D133, D134), the browser allowlist (D136).
- `src/app/api/funnel/route.ts` (new): the browser's events, rate-limited per IP (D136); `src/lib/funnel-client.ts` (new): `sessionStorage` id and `sendFunnelEvent()`.
- Where events are written: `src/server/auth/config.ts` (`CONSENT_GRANTED`, `GoogleGrant`), `src/components/auth/LandingView.tsx` and the login page (`LANDING_VIEW`, `GOOGLE_CLICK`, `CONSENT_DENIED`), the landing video (`VIDEO_PLAY`, `VIDEO_COMPLETE` at 48 s), the LLM connection save/test path (`AI_CONNECTED`), `src/app/(app)/quadro/page.tsx` (`FIRST_BOARD_SEEN`).
- `src/server/gmail/client.ts`: counts calls, errors and quota units per minute, flushed to `GmailApiMinute` at the end of each job (D146).
- `src/server/account/disconnect.ts`, `src/server/auth/google-tokens.ts`, `src/server/gmail/*sync*.ts`: set `statusChangedAt`, `lastSyncErrorAt`, `GoogleGrant.disconnectedAt`.
- `src/server/analysis/process-thread.ts`: sets `Thread.analyzedAt` (D147).
- `src/server/notes/lifecycle.ts` (or a new daily admin job): deletes access-log rows older than 2 years, anonymous funnel events older than 13 months and `GmailApiMinute` rows older than 7 days (D163, D136, D146).

### Metrics (task 3)

- `src/server/admin/time.ts` (new): São Paulo days and Monday weeks, `weekStart`, `weeksBack(n)`.
- `src/server/admin/min-group.ts` (new): the one minimum-group helper (D139).
- `src/server/admin/north-star.ts`, `actives.ts`, `funnel.ts`, `activation.ts`, `cohorts.ts`, `quality.ts`, `value.ts`, `operations.ts` (new): one module per block, each returning plain numbers.
- `src/server/admin/kpis.ts` (new): `loadKpis(period)` that runs them all, cached for 10 minutes (D150).
- `src/lib/admin-format.ts` (new): pt-BR numbers, "N pessoas", durations, "Atualizado às HH:MM".
- Tests: `src/server/admin/*.test.ts` (pure parts), `tests/db/admin-metrics.db.test.ts` (new: a seeded fixture with staff, cohorts, small providers).

### Pages (tasks 4–5)

- `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/admin/usuarios/page.tsx`, `src/app/admin/actions.ts` (new). Outside `(app)`, so the user app's layout and links don't apply (req. 4).
- `src/components/admin/AdminShell.tsx`, `KpisScreen.tsx`, `NorthStar.tsx`, `Funnel.tsx`, `CohortTable.tsx`, `ReasonBars.tsx`, `ProviderTable.tsx`, `CapMeter.tsx`, `Tile.tsx` (new).
- `src/components/admin/UsersScreen.tsx`, `UserDrawer.tsx`, `DeleteAccountDialog.tsx` (new).
- `src/server/admin/users.ts` (new): search, filters with counts, page of 25, details (D151–D155). Only allow-listed columns (req. 29).
- `src/server/account/delete-account.ts` (new): the account deletion (D130).
- `src/lib/copy.ts` (or `src/lib/admin-copy.ts`): every admin string.
- Tests next to each component (`*.test.tsx`, axe), `tests/db/admin-users.db.test.ts`, `tests/db/delete-account.db.test.ts` (new).

### Guard, policy, checks (tasks 6–7)

- `tests/guards/admin-no-gmail-data.test.ts` (new, static) and `tests/db/admin-no-gmail-data.db.test.ts` (new, seeded).
- `src/app/privacidade/page.tsx` (new, public) and `src/proxy.ts`'s public paths (D158).
- `design-changes.md` (not committed): the v6 notes.

## Decisions (Open Questions, gaps, and changes to D1–D122)

Each one is the simplest reasonable option that follows the PRD. Change any of them before we reach the task that uses it.

### Open Questions in the PRD

| # | Question | Decision |
| --- | --- | --- |
| D123 | Show users who at Pinbox opened their account (OQ 1, LGPD) | **Waiting for the owner.** Not built (PRD default). The log keeps everything such a page would need, for 2 years. Have the privacy text and this flow reviewed by a lawyer before launch. |
| D124 | Session-only funnel IDs vs. a first-party cookie (OQ 2) | **Waiting for the owner.** `sessionStorage` only (PRD default): a visit today and a sign-in tomorrow count as two sessions. |
| D125 | Alerts by email or Slack (OQ 3) | **Waiting for the owner.** None (PRD default). The orange meter and the failed-jobs tile are the only warnings. |
| D126 | What makes someone "ativo" (OQ 4) | Opening the app is enough (PRD default): any signed-in page or server action that day (D135). |
| D127 | Gmail data shown to support with the user's consent (OQ 5) | Out of scope, as the PRD says. Nothing in this version can show it. |
| D128 | The North Star's name (OQ 6) | The page uses the PRD's copy. In code it's `loopsClosed`. |

### Gaps the PRD leaves open

| # | Question | Decision |
| --- | --- | --- |
| D129 | Checking staff in `src/proxy.ts` (req. 2) | The proxy runs on Node.js in this Next.js version, but today it makes no database call by design, and the docs say not to rely on it alone. So, for `/admin` paths only: no session cookie → rewrite to a 404; with a cookie → one read (cookie token hash → session → `StaffMember`), and a non-staff session → the same 404. The **real** check is `requireStaff()`, called first in every admin page loader and server action; it calls `notFound()`. A user who isn't staff never gets a redirect, a 403 or a different page. |
| D130 | "The existing account deletion" (req. 31) | **There is none:** users can only "Desconectar Gmail" (D1), which keeps the user row, Settings and the LLM connection. So `deleteAccount(deps, userId)` reuses that path (revoke the Google token, remove schedules, cancel jobs, end sessions), then deletes the email data and the user row in one go; the rest goes by cascade. It refuses staff accounts (staff are removed with the CLI first). A user-facing "Excluir conta" is not in this PRD. **Review point:** say if users should get it too, as a later PRD. |
| D131 | The Google cap and the exit tiles (req. 17, 20) | `GoogleGrant`: `subHash` (HMAC-SHA256 of the Google `sub` with `GOOGLE_GRANT_SALT`, or a key derived from `ENCRYPTION_KEY` when that is unset; unique), `firstGrantedAt`, `disconnectedAt`, `deletedAt`. No foreign key, so it survives deletions without personal data. Written in the Auth.js `signIn` event; a script fills it for existing accounts. Cap = all rows. "Desconectaram o Gmail" = `disconnectedAt` this week; "Excluíram a conta" = `deletedAt` this week. "Precisam reconectar há 7+ dias" = `NEEDS_RECONNECT` with the new `GoogleAccount.statusChangedAt` 7+ days ago. `DISCONNECTED` isn't counted there: the design's line is "contas paradas sem aviso de saída", and disconnecting is a notice. With `GOOGLE_OAUTH_STATUS=testing` the tile adds a note that test-mode authorizations expire every 7 days. |
| D132 | `CONSENT_DENIED` (req. 6, 16) | Sent by the login page from the browser when it loads with the error for "Gmail not granted" (PRD 0001 req. 5) or Google's "access denied". The design's line is 'voltaram com "O Pinbox precisa ler seu Gmail"'. |
| D133 | Joining a browser session to the user (req. 16) without a cookie | `sessionStorage` survives the Google redirect within the same tab. `CONSENT_GRANTED` is written by the server in the `signIn` event, once per user (the first time its `GoogleGrant` is created). The first signed-in page then sends its session id to `/api/funnel`, and the server copies it onto that user's `CONSENT_GRANTED` row if the row has none. |
| D134 | When `FIRST_BOARD_SEEN` and `AI_CONNECTED` happen | `FIRST_BOARD_SEEN`: the first `/quadro` render after the first import finished. `AI_CONNECTED`: the first time an `LlmConnection` becomes `CONNECTED`. Both once per user, by the server. |
| D135 | Recording activity (req. 5) and "Último acesso" with a time (req. 27) | `recordActivity(userId)` runs from `requireUser()` (pages and actions) after the response, with `after()` (read its guide first). A per-process set of `userId:day` keeps it to one `INSERT … ON CONFLICT DO NOTHING` per user per day. The day row has no time, so the table's "Hoje, HH:MM" comes from a new `User.lastSeenAt`, updated in the same step at most every 10 minutes per user. |
| D136 | `/api/funnel` (req. 6) | Accepts only the browser events (`LANDING_VIEW`, `GOOGLE_CLICK`, `CONSENT_DENIED`, `VIDEO_PLAY`, `VIDEO_COMPLETE`) and the session link of D133; the three server events are refused. Body: `{ name, sessionId }`, validated with Zod. Rate limit: an in-memory bucket per IP, 60 a minute; the IP is used only for that and never logged or stored. Fine for one server today; a shared limit is needed before running several. Events without a user are deleted after 13 months by the daily job. |
| D137 | "Loops closed" (req. 7) | A `DONE` feedback event on the day (undo deletes the event, so the ones left weren't undone), or a `FollowUp.answeredAt` on the day. A person counts once per week. |
| D138 | AI failures and providers (req. 8, 18) | "Análises" = threads with a `CLASSIFY` call in the period; "com falha" = those of them whose `analysisState` is `FAILED`. The provider of a failure is the provider on that thread's latest `CLASSIFY` call. "Post-its certeiros" per provider uses `Note.llmProvider`. "Usuários" per provider = users whose connection is that provider now. |
| D139 | The minimum group (req. 10) | One helper, `minGroup(people, value)`: `{ hidden: true }` under 10 distinct users, otherwise the value. Used for cohorts, provider rows and "Outros" (the small providers pooled, hidden if still under 10). Totals over the whole base are always shown, even with fewer than 10 users in all. |
| D140 | Cohort weeks (req. 17) | Cohort = Monday week of the user's `CONSENT_GRANTED` (São Paulo). "Semana N" = the N-th full week after the signup week. Only finished weeks get a value; the week in progress and later ones show "·". "Retenção na semana 4" = week-4 values of the visible cohorts that have one, weighted by cohort size. |
| D141 | Cohort cell text color (req. 17: white above 45%) | D53's rule: white or black, whichever contrasts more with the cell's shade. Same reason as D53: black text on a 50% black cell fails contrast. |
| D142 | The North Star's weeks (req. 14) | "Esta semana" = Monday 00:00 to now (São Paulo). "+N" compares it with the whole of last week, as the design does. "X% dos ativos" = North Star ÷ "Ativos na semana". The sparkline's 12 points end with this week. |
| D143 | "Ativos na semana" line (req. 15) | "de N contas conectadas" = Google accounts `ACTIVE` now; "+N" = this week's actives minus last week's (a minus sign when lower). |
| D144 | Activation and time to first post-it (req. 15, 16) | Activation: users whose `FIRST_BOARD_SEEN` is in the period and at least 48 h ago; activated = a `DONE` event within 48 h of it. "Tempo até o primeiro post-it" = median from `CONSENT_GRANTED` to `FIRST_BOARD_SEEN` for users who signed up in the period, as "14 min" or "1h 05min". |
| D145 | "Tempo de volta por usuário" (req. 19) | For each user active in the period: their Tempo de volta in the period (PRD 0004's function) ÷ the period's weeks; the median of those. |
| D146 | Gmail API errors and quota (req. 20) | Pinbox doesn't count Gmail calls today. The Gmail client counts calls, errors and quota units per minute in memory and writes them to `GmailApiMinute` (`minute`, `userId`, `calls`, `errors`, `units`) at the end of each job; rows are kept 7 days. "% das chamadas" = errors ÷ calls in the last 24 h. "% da cota usada" = the busiest user-minute of the last 24 h ÷ the per-user minute limit (6,000 units, the limit the first real import hit). **Review point:** that's the limit that actually throttled us; say if you'd rather see something else. |
| D147 | Sync delay (req. 20) | New `Thread.analyzedAt`, set when an analysis ends (done or failed). Delay of a message = its thread's `analyzedAt` − the message's `internalDate` (`sentAt`), for messages from others saved in the last 24 h and analyzed after they arrived. Median and p95. |
| D148 | Queue and failed jobs (req. 20) | Read from pg-boss's own tables (read the pg-boss 12 schema in 3.8): "Fila de análise" = `process-thread` jobs `created` or `retry` now; "Tarefas com falha" = jobs that ended `failed` in the last 24 h, all queues. |
| D149 | "Tokens por usuário ativo" and "Tempo da análise" (req. 20) | Tokens in + out of all `LlmCall`s in the last 24 h ÷ users with an activity day today or yesterday. "Tempo da análise" = median `latencyMs` of successful `CLASSIFY` calls in the last 24 h. |
| D150 | The 10-minute cache (req. 21) | The cache API this Next.js version provides (read its guide in 4.1), keyed by period. The payload carries the time it was computed, shown as "Atualizado às HH:MM". The staff check and the `VIEW_KPIS` log row run on every view, outside the cache, before the data is returned. |
| D151 | Usuários page state | URL state, as D52: `/admin/usuarios?q=…&filtro=gmail&pagina=2`. Filters: `todos`, `gmail`, `ia`, `inativos`. The search box updates the URL 300 ms after typing stops. Each search writes `SEARCH_USERS` without its text. The list includes staff accounts (it isn't a metric). With a search, the line reads "Mostrando N de M" with M = the matches. |
| D152 | Opening the drawer (req. 28) | `?usuario=<id>` in the URL, so reload and back work. The details come from a server action that checks staff, writes `VIEW_USER` and only then returns them. Every opening is a new log row, reloads included. |
| D153 | Error codes in the drawer (req. 28) | Gmail: `GoogleAccount.lastSyncError` (already a short code) through an allowlist of known codes, anything else shown as `unknown_error`, with the new `lastSyncErrorAt`. AI: `llm_` + the stored `LlmErrorKind` in lowercase (`llm_auth`, `llm_unreachable`…) with `lastCheckedAt`. The design's `llm_timeout` doesn't exist in Pinbox; a timeout is `llm_unreachable`. |
| D154 | Chips for states the PRD doesn't list (req. 27) | Gmail: `ACTIVE` + first sync running → "Sincronizando"; `ACTIVE` → "Conectado"; `NEEDS_RECONNECT` → "Precisa reconectar"; `DISCONNECTED` → "Desconectado" (gray, new). AI: `CONNECTED` → "Funcionando", `ERROR` → "Com erro", no connection or `NOT_CONFIGURED` → "Nenhuma" / "Não conectada". Provider names as in Settings ("Local (Ollama)"…). |
| D155 | The short ID (req. 27) | The first 8 characters, as the PRD says. Pinbox IDs are UUIDv7, whose first characters encode the signup time, so people who signed up within the same minute share them; the drawer shows the full ID, and search accepts any prefix. |
| D156 | "Pedir nova sincronização" on an account that isn't connected | The button stays; the action answers with the snackbar "Não dá para sincronizar: o Gmail desta conta não está conectado." (new copy, **review point**) and logs `RESYNC_USER` all the same. Connected: history sync, or the 30-day import when there is no `historyId` (D12). |
| D157 | Delete confirmation (req. 31) | The typed text matches when it equals the email after removing all whitespace and lowercasing both. The button is `aria-disabled` (D116's pattern). The action checks `ADMIN` and the email again on the server. Staff accounts and your own account can't be deleted here. |
| D158 | The privacy policy (req. 32) | **There is no privacy policy page today.** A public `/privacidade` page holds the PRD's paragraph and the promises the app already makes (read-only Gmail, no email text stored, your AI provider), linked from the login page's footer. **Waiting for the owner:** the full policy text and its legal review. |
| D159 | Admin shell details (req. 4) | Outside the `(app)` layout. "Voltar ao app" → `/quadro`. The name at the bottom is the staff member's `User.name`. The admin area isn't in the demo. |
| D160 | `admin:grant` (req. 1) | The email must belong to someone who signed in once. `createdBy` = `"cli"`. Running it again changes the role. `--remove` deletes the row (not a UI feature, so not against the non-goals). |
| D161 | The access log (req. 3) | `staffUserId` and `targetUserId` are plain IDs without foreign keys, so rows survive both accounts' deletion. The IP comes from the request (first `x-forwarded-for` hop when behind a proxy) and is truncated before it's written. Rows older than 2 years are deleted by the daily job. |
| D162 | Staff excluded from metrics (req. 5) | Every metric query leaves out users with a `StaffMember` row, through one shared SQL fragment, tested once. |

### Where the design and the PRD differ (the PRD wins unless you say otherwise)

| # | Design | Decision |
| --- | --- | --- |
| D163 | The four tiles next to the North Star use 34 px values | 40 px, as PRD §6 says for tiles. |
| D164 | Filter buttons 40 px, "Copiar" 32 px, period control 40 px | 40 px tall with a 44 px hit area (PRD §6). "Copiar" grows to 40 px. |
| D165 | While searching, the line reads "N resultados" | The PRD's line in every case (D151). |
| D166 | Cohort text turns white above 45% | D141. |

### Changes to D1–D122

| # | What v6 changes |
| --- | --- |
| D1 | **Extended:** "Desconectar Gmail" also sets `GoogleGrant.disconnectedAt` and `GoogleAccount.statusChangedAt`. It still keeps the user row; only the admin's "Excluir conta" deletes it (D130). |
| D12 | **Reused** by "Pedir nova sincronização" (D156). |
| D44 | **Reused:** tokens and latency come from `LlmCall` (D149). |
| D45 / D116 | **Reused** in the admin snackbars (3 s) and the disabled delete button. |
| D52 | **Extended:** `/admin?periodo=30` (`7`, `30`, `90`; 30 is the plain URL) and D151's URL. |
| D53 | **Reused** for cohort cells (D141). |
| Auth | The `signIn` event also writes `GoogleGrant` and the one-time `CONSENT_GRANTED`; `requireUser()` also records activity. Sign-in, scopes and the session don't change otherwise. |

## Tasks

- [x] 1.0 Access: staff, the CLI, 404s and the access log
  - [x] 1.1 Schema: `StaffMember`, `AdminAccessLog`, `StaffRole`, `AdminAction`. Migration. DB tests: a staff row goes with its user; log rows survive the deletion of both users (D161); the schema guard passes unchanged.
    - Done: `StaffMember` (`staff_members`: unique `userId`, `role` `StaffRole`, `createdBy`; goes with its user) and `AdminAccessLog` (`admin_access_logs`: `staffUserId`, `action` `AdminAction`, `targetUserId`, `at`, truncated `ip`; no foreign keys, indexes `(staffUserId, at)` and `(at)`). Migration `20261213052528_v6_admin_access`. `resetTestDb` now also empties `admin_access_logs`, the one table the user cascade can't reach. New `tests/db/v6-tables.db.test.ts` (4). Schema guard unchanged and passing; typecheck clean; `pnpm build` exit 0.
  - [x] 1.2 `pnpm admin:grant <email> <ADMIN|SUPPORT>` and `--remove` (D160). Tests for a new grant, a role change, an unknown email, a bad role.
    - Done: `src/server/admin/grant.ts`: `parseGrantArgs` (email + `ADMIN`/`SUPPORT` in any case, or `--remove`; usage or "Papel desconhecido" otherwise) and `runGrant` (finds the user by email ignoring case; refuses an email nobody signed in with; grant, role change, "já era" and remove, with `createdBy = "cli"`). `scripts/admin-grant.ts` + `pnpm admin:grant`: prints one short line, exit 1 on errors. Tests: `grant.test.ts` (3), `tests/db/admin-grant.db.test.ts` (4). Typecheck, lint clean; `pnpm build` exit 0.
  - [x] 1.3 `requireStaff(role?)` and `logAccess()` with `truncateIp()` (/24, /48). Unit tests for IPv4, IPv6, mapped IPv4 and a missing IP; DB tests that the row is written before the caller gets anything back.
    - Done: `src/server/admin/access-log.ts`: `truncateIp` (/24 for IPv4, /48 for IPv6, mapped IPv4 as IPv4, brackets and zone IDs dropped, anything else null), `clientIp` (first `x-forwarded-for` hop, then `x-real-ip`), `logAccess` and `withAccessLog` (the row first, then the load; a failed write loads nothing). `src/server/admin/staff.ts`: `getStaff` (once per request), `requireStaff(role?)` (`notFound()` without a session, without a staff row, or for SUPPORT where ADMIN is needed) and `staffAccess(staff, action, target, load)` for pages and actions. Tests: `access-log.test.ts` (16), `staff.test.ts` (4), `tests/db/admin-access-log.db.test.ts` (4). Typecheck, lint clean; `pnpm build` exit 0.
  - [x] 1.4 The proxy's `/admin` branch (D129) and an empty `src/app/admin/layout.tsx` + `page.tsx` that call `requireStaff()`. Tests: no cookie, a non-staff session and an expired session all get a 404 (no redirect); `SUPPORT` and `ADMIN` get the page.
    - Done: `src/proxy.ts` is now async: `/admin` and `/admin/*` (not look-alikes such as `/administracao`) go through `adminProxy`, which reads the session cookie, asks `isStaffSessionToken` (`src/server/admin/proxy-staff.ts`: SHA-256 of the token → unexpired session → staff row), and rewrites everyone else, a failed check included, to `/_nao-encontrado`, a path no route matches (folders starting with "_" are private), so the answer is the ordinary 404. `routes.admin` / `routes.adminUsers` and `ADMIN_BASE`. `src/app/admin/layout.tsx` (noindex; `requireStaff()` inside a Suspense with an empty fallback, so nothing streams before the check) and placeholder pages for `/admin` and `/admin/usuarios` that call `requireStaff()` too. Found on the way: a `beforeEach(() => mock.mockReset())` returns the mock, and Vitest runs a returned function as teardown, so the setup uses braces. Live check on the dev server: `/admin`, `/admin/usuarios` and `/admin?periodo=7` answer 404 without a cookie and with a bogus one, with no redirect and no admin text; `/quadro` unchanged. Tests: `src/proxy.test.ts` (+9: 404 without a cookie and no database read, non-staff, a failing check, staff through, look-alike path). Typecheck, lint clean; unit + ui 1604, db 349; `pnpm build` exit 0.

- [x] 2.0 Data the metrics need
  - [x] 2.1 Schema: `UserActivityDay`, `FunnelEvent` + `FunnelEventName`, `GoogleGrant`, `GmailApiMinute`, `User.lastSeenAt`, `GoogleAccount.statusChangedAt` / `lastSyncErrorAt`, `Thread.analyzedAt`; the env keys (`GOOGLE_USER_CAP`, `GOOGLE_OAUTH_STATUS`, `GOOGLE_GRANT_SALT` in `gen-secrets` and `.env.example`). Migration and DB tests.
    - Done: Migration `20261213053516_v6_admin_data`: `UserActivityDay` (`user_activity_days`, key `(userId, day)` with `day` a date, index on `day`), `FunnelEvent` (`funnel_events`, `FunnelEventName`, nullable `sessionId`, `userId` set to null when the user is deleted, indexes `(name, at)` and `userId`, plus a hand-written partial unique index `(user_id, name)` for `CONSENT_GRANTED`, `AI_CONNECTED` and `FIRST_BOARD_SEEN`), `GoogleGrant` (`google_grants`: unique `subHash`, `firstGrantedAt`, `disconnectedAt`, `deletedAt`, no link to users), `GmailApiMinute` (`gmail_api_minutes`: unique `(userId, minute)`, index on `minute`), `User.lastSeenAt`, `GoogleAccount.statusChangedAt` / `lastSyncErrorAt`, `Thread.analyzedAt`. `resetTestDb` also empties `google_grants` and `funnel_events`. Env: `GOOGLE_USER_CAP` (whole number, default 100), `GOOGLE_OAUTH_STATUS` (`testing` default, or `production`) and `GOOGLE_GRANT_SALT` (**optional**, at least 32 characters; without it the hash key is derived from `ENCRYPTION_KEY`, so your `.env.local` needs no change; noted in `.env.example`, printed by `pnpm gen:secrets`). Tests: `src/env.test.ts` (+1, and the salt is checked as empty in the example), `tests/db/v6-tables.db.test.ts` (+6). Schema guard unchanged; typecheck, lint clean; `pnpm build` exit 0.
  - [x] 2.2 `recordActivity` from `requireUser()` with `after()` (D135). Tests: one row per user per day however many pages; the São Paulo day at 23:30 and 00:30; `lastSeenAt` at most every 10 minutes; nothing runs while prerendering.
    - Done: `src/server/activity/record.ts`: `recordActivity(db, userId, now)` writes the São Paulo day (`createMany` with `skipDuplicates`, so another process writing it first is fine) and `User.lastSeenAt` at most every 10 minutes; a per-process memory skips both on most requests, and forgets on a failed write so the next request retries. `getCurrentUser()` (which every page, action and `requireStaff` goes through, after `io()`, so never while prerendering) schedules it with `after()` once there is a user; a failure only logs a warning. New `src/server/admin/time.ts`: `ADMIN_TIME_ZONE`, `adminDay`, `dayAsDate`, `addDays`, `weekStartDay`, `dayStart`. Tests: `time.test.ts` (4), `session.test.ts` (+2: scheduled after the response, nothing without a session), `tests/db/activity.db.test.ts` (3: one row per São Paulo day at 23:30 and 00:30, a duplicate from another process, the 10-minute rule). Typecheck, lint clean; unit + ui 1611; `pnpm build` exit 0.
  - [x] 2.3 Funnel, browser side: `sessionStorage` id, `/api/funnel` with the allowlist and the per-IP limit (D136), `LANDING_VIEW`, `GOOGLE_CLICK`, `CONSENT_DENIED` (D132), `VIDEO_PLAY`, `VIDEO_COMPLETE` at 48 s. Tests: refused names, a bad body, the limit, no IP in the row or the logs, no cookie set.
    - Done: `src/lib/funnel.ts` (the five browser events, `/api/funnel`, the session key, 48 s) and `src/lib/funnel-client.ts`: `funnelSessionId()` (a `crypto.randomUUID()` in `sessionStorage`, nothing when storage is blocked), `sendFunnelEvent(name)` (once per tab per event, `sendBeacon` with a fetch-keepalive fallback, so the click that leaves for Google still gets through) and `linkFunnelSession()` (for 2.4). `src/app/api/funnel/route.ts`: per-IP limit of 60 a minute (`src/server/funnel/rate-limit.ts`, in memory, bounded keys), 1 KB body cap, Zod `funnelBodySchema` (strict: browser events only, or `{ link }`), 204 on success; no cookie, and the row has no IP and no user. Events: `LANDING_VIEW` from `LandingView`, `CONSENT_DENIED` from `/entrar` when the error is "Gmail declined" (D132), `GOOGLE_CLICK` from `PendingGoogleButton`, `VIDEO_PLAY` and `VIDEO_COMPLETE` (48 s) from `LandingVideo`, through `FunnelBeacon` / `FunnelLink`. Live check: `/entrar?error=GmailNotGranted` wrote one `LANDING_VIEW` and one `CONSENT_DENIED` for the same tab, no user, no cookie (the dev server needed a restart for the new Prisma client; I deleted the two test rows afterwards). Tests: `funnel-client.test.ts` (5), `rate-limit.test.ts` (2), `route.test.ts` (9: no IP/user/cookie stored, server-only and unknown names, bad id, extra field, bad JSON, 1 KB, the limit, the link), `FunnelBeacon.test.tsx` (5). Typecheck, lint clean; unit + ui 1632; `pnpm build` exit 0.
  - [x] 2.4 Funnel, server side: `GoogleGrant` and `CONSENT_GRANTED` in the `signIn` event (once per user), the session link (D133), `AI_CONNECTED` and `FIRST_BOARD_SEEN` once each (D134). The backfill script for existing accounts. DB tests, including a second sign-in that writes nothing.
    - Done: `src/server/funnel/server-events.ts`: `grantKey` (`GOOGLE_GRANT_SALT`, or an HMAC of `ENCRYPTION_KEY` with a fixed label), `hashGoogleSub` (HMAC-SHA256, hex), `recordOnce` (`createMany` + `skipDuplicates` on the partial unique index), `recordGoogleConsent` (grant + `CONSENT_GRANTED`, both once), `linkFunnelSession` (only a `CONSENT_GRANTED` of the last hour without a session id, so an old signup never takes a new tab's id) and `recordFirstBoardSeen` (per-process memory). Wiring: the Auth.js `signIn` event calls `deps.recordConsent` (a failure only logs; the sync is still queued); `saveConnection` writes `AI_CONNECTED` after a successful save; `getBoardData` writes `FIRST_BOARD_SEEN` with `after()` once the first import is done; `FunnelLink` in the `(app)` layout sends the tab's id once. `pnpm admin:backfill` (`src/server/funnel/backfill.ts`): grants and the three one-time events for accounts from before v6, dated when they happened (account creation, first import, LLM connection), so a later sign-in adds nothing. Ran on the dev database: 2 grants and 5 events, then 0 and 0 on a second run. Tests: `tests/db/funnel-server.db.test.ts` (7), `adapter.test.ts` (+2), `llm-connection.db.test.ts` (+1), `route.test.ts` updated. Typecheck, lint clean; unit + ui 1634, db 366; `pnpm build` exit 0.
  - [x] 2.5 Operations data: `statusChangedAt` and `lastSyncErrorAt` where the account's status and sync error change; `GoogleGrant.disconnectedAt` in "Desconectar Gmail"; `Thread.analyzedAt` in process-thread; Gmail call counts flushed to `GmailApiMinute` (D146); the daily clean-up (access log 2 years, anonymous funnel events 13 months, `GmailApiMinute` 7 days). DB tests.
    - Done: `GoogleAccount.statusChangedAt`: set on creation, on reconnect only when the status really changes (`saveGoogleAccount` reads the old status), in `markNeedsReconnect` and in "Desconectar Gmail". `lastSyncErrorAt` with every `lastSyncError` code in first and history sync (kept as "when the last error happened"; the drawer shows it only next to a code). `GoogleGrant.disconnectedAt` in `disconnectGmail` (the grant key is passed in `DisconnectDeps.grantKey`). `Thread.analyzedAt` with the DONE/FAILED write in process-thread. `src/server/gmail/usage.ts`: the client counts every attempt (calls, errors, units, per user-minute, in memory; `countCall` dep), the worker flushes after every job (`registerHandlers`' new `afterJob`, which never fails a job), and any process flushes a minute after its first count (the web app's "Cobrar"); failed saves wait for the next flush, a deleted user's counts are dropped. `src/server/admin/cleanup.ts` + job `admin-cleanup` (no payload), scheduled at 03:30 São Paulo when the worker starts: access log after 24 months, funnel events without a user after 13 months, `GmailApiMinute` after 7 days. Tests: `tests/db/admin-ops.db.test.ts` (4), `usage.test.ts` (2), `client.test.ts` (+1), `queue.test.ts` (+2), `disconnect.db.test.ts` (+1), `analyzedAt` and `lastSyncErrorAt` in the process-thread, first-sync and history-sync DB tests. Typecheck, lint clean; unit + ui 1639, db 371, guards 141; `pnpm build` exit 0. Worker restarted on the new client: started, schedules reconciled, `admin-cleanup` scheduled.

- [ ] 3.0 Metric queries in `src/server/admin/`
  - [ ] 3.1 `time.ts` (São Paulo days, Monday weeks), `min-group.ts` (D139) and the staff-exclusion fragment (D162). Unit tests, and a DB test that a staff member's activity, notes and calls count nowhere.
  - [ ] 3.2 A seeded fixture for every block (`tests/db/admin-metrics.db.test.ts`): about 30 users over 10 weeks, one staff member, a cohort of 9, providers of 12, 11, 4 and 3 users.
  - [ ] 3.3 North Star and actives (req. 14, 15; D137, D142, D143), 12 weeks.
  - [ ] 3.4 Funnel, signups, activation, time to first post-it, refusals (req. 15, 16; D133, D144).
  - [ ] 3.5 Cohorts, week-4 retention and the three exit tiles (req. 17; D131, D140).
  - [ ] 3.6 Quality: post-its certeiros (PRD 0004's formula over all users), rescued per 1,000 ignored, failed analyses, rejection reasons, providers with "Outros" (req. 18; D138).
  - [ ] 3.7 Value: Tempo de volta per user, answered follow-ups, reply time, with req. 22's "—" (req. 19; D145).
  - [ ] 3.8 Operations: the cap, sync delay, queue, failed jobs, Gmail errors and quota, tokens, analysis time (req. 20; D146–D149). If any query takes more than 2 s on the fixture, say so before going on (Tech. §7).

- [ ] 4.0 The Indicadores page (`/admin`)
  - [ ] 4.1 `loadKpis(period)` behind the 10-minute cache (D150); `VIEW_KPIS` on every view. Tests: a second view within 10 minutes doesn't recompute but still logs; "Atualizado às" is the compute time.
  - [ ] 4.2 `AdminShell` (black sidebar, "Admin" badge, links with `aria-current`, "Voltar ao app", the staff name and "Seu acesso a esta área fica registrado.") and the header with the period control (`?periodo=`).
  - [ ] 4.3 North Star card with the sparkline (`aria-label` with the first and last values) and the four tiles.
  - [ ] 4.4 Acquisition: the funnel (bars, counts, rates, worst step underlined in orange, the cream "Maior queda" strip, tooltips on hover and focus) and its two tiles.
  - [ ] 4.5 Retention: the cohort table (`<th scope>`, one-hue cells, "oculto", "·", tooltips) and the three tiles, with the testing-mode note (D131).
  - [ ] 4.6 Quality, value and operations blocks, the cap meter (`role="meter"`, orange at 80, hidden when `GOOGLE_USER_CAP=0`), and the footer line. axe on the whole page; no name, email or ID anywhere in the HTML (test).

- [ ] 5.0 The Usuários page (`/admin/usuarios`)
  - [ ] 5.1 `users.ts`: search (name or email part, ID prefix, case-insensitive), the four filters with counts, newest first, 25 a page, only allow-listed columns (req. 25–27; D151, D154, D155). `SEARCH_USERS` without the text. DB tests.
  - [ ] 5.2 The page: search box (300 ms), filter buttons (`aria-pressed`), table, chips, "Último acesso", the line under it, the empty result, pagination. axe.
  - [ ] 5.3 The drawer (`role="dialog"`, focus trap, Escape, focus back to "Detalhes"): `VIEW_USER` first (D152), the cream strip, Conta with "Copiar", Conexões with codes only (D153), the six usage tiles, the footer note. axe.
  - [ ] 5.4 "Pedir nova sincronização" (req. 30; D156), with its snackbar and `RESYNC_USER`.
  - [ ] 5.5 `deleteAccount` (D130) and "Excluir conta…" (`ADMIN` only, hidden for `SUPPORT`, refused on the server for `SUPPORT`): the `alertdialog`, the email check (D157), `DELETE_USER` that survives, `GoogleGrant.deletedAt`, the snackbar. DB test that nothing of the user is left except the grant hash and the log row.

- [ ] 6.0 Privacy guard and policy
  - [ ] 6.1 The guard (req. 29): a static test that `src/server/admin/**` never selects forbidden columns (note title, summary, task, output, `waitFor`, thread subject, message addresses and names, contact names and emails, calendar events, LLM prompts) and that admin pages import only `src/server/admin/*`; a DB test that seeds a user with known titles, subjects and contacts, renders both pages and calls every admin action, and finds none of those strings in any output.
  - [ ] 6.2 `/privacidade` (D158) with the req. 32 paragraph, linked from the login page; a public path in the proxy. Tests.

- [ ] 7.0 Checks and the manual run
  - [ ] 7.1 Accessibility: axe on both pages, the drawer and the alert dialog; a keyboard pass (tooltips on focus, focus traps, return focus).
  - [ ] 7.2 Copy check against the PRD, string by string, and pt-BR number formats.
  - [ ] 7.3 Manual run (needs you): grant yourself `ADMIN` with the CLI and open both pages; then, as a non-staff account (or after `--remove`), check that `/admin` and `/admin/usuarios` are 404s. I check the access log by counts only.
  - [ ] 7.4 Full run (typecheck, lint, unit + ui, db, build, guard tests) and the `design-changes.md` notes for D163–D166.
