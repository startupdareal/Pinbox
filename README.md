# Pinbox

**Your inbox as a board of post-its.** Pinbox reads your Gmail and pins only what matters:
the emails that need a reply, an action or have a deadline, the ones still waiting for
someone's answer, and a short daily summary. Everything else goes to "Ignorados". It never
sends, changes or deletes anything in your Gmail.

![The board: a daily summary, category filters and one post-it per conversation that needs you](docs/screenshots/board.png)

<sub>The demo board, with a made-up inbox. The interface is in Brazilian Portuguese.</sub>

## What it does

- **Sorts every conversation** into Precisa responder (needs a reply), Precisa de ação
  (needs an action), Prazos (deadlines), Para saber (good to know) or Ignorados (skipped),
  and writes a short post-it for each one that needs you.
- **Watches the emails you sent.** A question, proposal or invoice you sent becomes an
  "Aguardando resposta" (waiting for a reply) post-it. If nobody answers, Pinbox drafts a
  short follow-up for you to copy. It never sends it.
- **Builds an Agenda** from the meetings, interviews and deadlines it finds in your
  emails, without touching Google Calendar. Each event can be downloaded as an `.ics`
  file.
- **Custom boards**: describe a goal ("my move in January") and the AI gathers the
  conversations that belong to it. It can also suggest boards from themes in your
  post-its.
- **Stats for nerds**: how much reading time Pinbox saved you, how it's calculated, and
  every post-it you rejected as a mistake.
- **An admin area** for the team, with product metrics and per-account feature switches.
  It shows aggregates only and never anything that came from a user's Gmail.

| Stats for nerds                                                        | The team's admin area                                           |
| ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| ![Stats: time saved and what Pinbox found](docs/screenshots/stats.png) | ![Admin: aggregate product metrics](docs/screenshots/admin.png) |

**Try it without Google or an AI key.** Run the app (steps below) and open
`http://localhost:3000/demo`. It's the full interface on a made-up inbox, and what you
change stays in your browser. `/demo-free` is the same demo with two features locked, to
show the per-account switches from the admin side.

## How it's built

**Privacy is enforced by tests, not only by promises.**

- **Read-only Gmail.** Pinbox asks Google for `gmail.readonly` and nothing more, and
  `tests/guards/gmail-readonly.test.ts` fails if the code ever calls a Gmail endpoint that
  sends, modifies, trashes, deletes, labels or inserts.
- **No Google Calendar at all.** The Agenda is Pinbox's own. There's no Calendar scope,
  and `tests/guards/calendar-api.test.ts` fails if any code calls a Calendar API.
- **Email text isn't kept.** Bodies are read in memory to be analyzed and never stored or
  logged. `tests/guards/schema.test.ts` checks the database schema for this, and that
  tokens and keys are only stored encrypted.
- **Staff never see Gmail data**, as Google's Limited Use policy requires. The admin area
  shows aggregates, hides any slice under 10 people, and
  `tests/guards/admin-privacy.test.ts` checks its code never reads note titles, summaries
  or AI suggestions.

**Bring your own AI.** Each user connects their own model: Anthropic, OpenAI, Gemini,
Azure OpenAI, any OpenAI-compatible server, or a local Ollama, so their emails never leave
their machine. Every answer must match a JSON schema. An invalid answer is retried once,
then replaced by a plain fallback post-it. Prompts are versioned files in `prompts/`, and
`evals/` holds labeled test inboxes to score a prompt or model before switching to it.

**Two processes, one database.**

```mermaid
flowchart LR
  Browser -->|Next.js app| Web[Web app]
  Web --> DB[(Postgres)]
  Worker[Worker: pg-boss jobs] --> DB
  Worker -->|read-only| Gmail[Gmail API]
  Worker --> AI[The user's AI provider]
```

- **The web app** (Next.js): sign-in, the board, conversations, contacts, the Agenda,
  Stats, settings and the admin area.
- **The worker** (pg-boss): Gmail sync, AI analysis, the daily summary and custom boards.
  It runs separately, and nothing gets synced or analyzed unless it's running.

**Tested.** About 2,300 tests: unit and UI tests (jsdom, with axe accessibility checks)
and database tests against a real Postgres, plus the guard tests above. CI runs typecheck,
lint, formatting, tests and the build on every push.

**Built from written specs.** Each feature started as a PRD, and `tasks/` keeps each
one's task list with the decisions made along the way and why.

**Stack:** Next.js 16 and React 19, TypeScript, Prisma 7 on Postgres 17, pg-boss, Auth.js
(Google sign-in), Tailwind CSS 4, Zod and Vitest.

## Running it locally

A full Gmail setup takes a Google Cloud OAuth client (step 3). For the demo alone, skip
step 3: put placeholder values in `GOOGLE_CLIENT_ID` (it must end with
`.apps.googleusercontent.com`) and `GOOGLE_CLIENT_SECRET`, and no AI connection is needed.

### What you need

- Node.js 24 or newer.
- pnpm 12. Run `corepack enable` once and the version in `package.json` is used.
- Docker, for the local Postgres.
- A Google account, and access to [Google Cloud Console](https://console.cloud.google.com).
- An LLM to analyze the emails. Anthropic, OpenAI, Gemini, Azure OpenAI, any
  OpenAI-compatible server, or a local [Ollama](https://ollama.com). You pick it inside
  the app after signing in.

### 1. Install and configure

```sh
pnpm install          # also generates the Prisma client
cp .env.example .env.local
pnpm gen:secrets      # prints AUTH_SECRET and ENCRYPTION_KEY
```

Paste the two printed values into `.env.local`. Leave `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` empty for now: step 3 creates them. The other defaults work
locally.

`.env.local` is git-ignored. Never commit it: it holds your OAuth client secret and the
key that encrypts tokens and API keys in the database. If you lose `ENCRYPTION_KEY`, the
stored Google tokens and LLM keys can't be decrypted. Sign in again and re-enter the key.

### 2. Start the database

```sh
pnpm db:up        # Postgres 17 in Docker, on 127.0.0.1:5432, waits until it's healthy
pnpm db:migrate   # creates the tables
```

The first start also creates `pinbox_test`, a second database used only by `pnpm test:db`.
`pnpm db:down` stops the container. The data stays in the `pinbox-pg` Docker volume.

### 3. Create the Google OAuth client (Testing mode)

Pinbox signs you in with Google and reads Gmail through the same consent. For local use,
the OAuth client stays in **Testing** mode, with your own account as a test user. Taking
it to production needs Google's restricted-scope verification, which this project
doesn't cover yet.

In [Google Cloud Console](https://console.cloud.google.com):

1. **Create a project**, or pick one, from the project picker at the top.
2. **Enable the Gmail API**: _APIs & Services → Library_, search for "Gmail API", then
   _Enable_. Without this, sign-in works but every sync fails, and the worker log shows
   `gmail_forbidden:accessNotConfigured`.
3. **Set up the consent screen**: _Google Auth Platform_ (shown as _OAuth consent screen_
   in older consoles).
   - _Branding_: app name "Pinbox", your email as the support and developer contact.
   - _Audience_: user type **External**, publishing status **Testing**. Under
     _Test users_, add the Gmail address you will sign in with. Only test users can sign
     in.
   - _Data Access_: add exactly these four scopes: `openid`, `.../auth/userinfo.email`,
     `.../auth/userinfo.profile` and `.../auth/gmail.readonly`. The last one is listed as
     restricted, which is expected.
4. **Create the client**: _Clients → Create client_.
   - Application type: **Web application**.
   - Authorized JavaScript origin: `http://localhost:3000`.
   - Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`. It must
     be the full path, exactly.
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in
   `.env.local`.

> **Testing mode signs you out of Gmail after 7 days.** Google expires refresh tokens for
> apps in Testing mode after a week. Pinbox then shows "O Google encerrou o acesso" with
> a **Reconectar Gmail** button. Click it and sign in again. Your board is kept.

### 4. Run it

Use two terminals:

```sh
pnpm dev       # web app on http://localhost:3000
```

```sh
pnpm worker    # background jobs; use `pnpm worker:dev` to restart it when code changes
```

Open http://localhost:3000, choose **Entrar com Google** and accept the consent screen.
Google will warn that the app isn't verified. That is expected in Testing mode: choose
_Continue_.

Then go to **Configurações → Conexão com IA**:

1. Choose a provider and enter the model and key.
2. Click **Testar conexão**, then **Salvar conexão**.

The first sync starts after you sign in. Your board fills in as the worker analyzes the
last 7 days of conversations.

**The screens.**

- **Quadro** (`/quadro`): the board. Resolve a post-it with the check button (the snackbar
  says how much reading it saved you), or tell Pinbox "Onde erramos?". The quick switch
  above the board picks how many days of email it reads.
- **Agenda** (`/agenda`): the week or a list of the next 60 days. Each event links to the
  email it came from. "Não é um compromisso" removes it from the Agenda only.
- **Stats for nerds** (`/stats`, the chart button next to the gear): time saved, where it
  comes from, how it's calculated, and the "Rejeitados" tab with the AI's mistakes.

The worker doesn't reload on its own when you change code or run `pnpm db:generate`.
Restart it, or use `pnpm worker:dev`.

**Using Ollama.** Run Ollama locally and pull a model, for example `ollama pull llama3.1`.
Then choose _Local (Ollama)_ with the address `http://localhost:11434`. This needs
`LLM_ALLOW_PRIVATE_HOSTS=true`, the default in `.env.example`.

**Privacy.** With a cloud provider, the text of your emails is sent to that provider to be
analyzed. With Ollama, it never leaves your machine. OAuth tokens and API keys are
encrypted in the database, and they are never logged or sent to the browser.

#### Demo data (optional)

```sh
pnpm db:seed
```

This writes a made-up board for the user `voce@suaempresa.com.br`: notes, skipped emails,
contacts, a custom board, a daily summary, Agenda events and Stats history. It is for tests
and UI work. That address
can't sign in through Google, and the seed refuses any database that isn't on localhost.

#### Upgrading an existing database to v2

After `pnpm db:migrate`, run once:

```sh
pnpm notes:backfill-chars
```

It fills in the card lengths that "time saved" needs for notes made before v2. It is safe
to run more than once and prints only counts. Older notes get Agenda events the next time
their conversation is analyzed.

#### Upgrading an existing database to the Stats ledger (v4)

After `pnpm db:migrate` (and the v2 step above), run once, in this order:

```sh
pnpm notes:measure-chars
pnpm notes:backfill-time-entries
```

The first re-reads, read-only, the Gmail conversation of each note made before v2 and saves
only its character count. It calls no AI. The second writes one time-saved entry for each
note that has none, so Stats, the board's 7-day line and the ✓ snackbar count it. Both are
safe to run more than once and print only counts. A note that still has no length is listed
as "without time data" and counts in Coverage, not in Time.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test          # unit and UI tests (jsdom + axe accessibility checks)
pnpm test:db       # database tests; needs `pnpm db:up`, runs against pinbox_test
pnpm build
```

### The classification eval (optional, billed)

```sh
pnpm eval
```

This runs the email classifier on 35 made-up threads (`evals/classify-thread/cases.ts`)
and scores the results: the category, and where a case states them, the skip reason,
action kind, due date and Agenda events. Set `EVAL_PROVIDER`, `EVAL_MODEL` and `EVAL_API_KEY` in
`.env.local` first. Each run sends those threads to the provider and is billed by it.
Ollama runs it for free.

## Troubleshooting

| What you see                                                          | Cause and fix                                                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `redirect_uri_mismatch` from Google                                   | The redirect URI in the client must be exactly `http://localhost:3000/api/auth/callback/google`.                                                             |
| "Access blocked: … has not completed the Google verification process" | Your address isn't a test user. Add it under _Audience → Test users_.                                                                                        |
| Signed in, but the board never fills                                  | Is `pnpm worker` running? Is an LLM connection saved in Configurações? `accessNotConfigured` in the worker log means the Gmail API isn't enabled (step 3.2). |
| "O Google encerrou o acesso" after about a week                       | The Testing-mode refresh token expired. Click **Reconectar Gmail**.                                                                                          |
| `pnpm db:up` fails on port 5432                                       | Another Postgres is using the port. Stop it, or change the port in `docker-compose.yml` and in `DATABASE_URL`.                                               |
| The app exits listing missing variables                               | `.env.local` is missing a value. Compare it with `.env.example`.                                                                                             |

## Deploying (notes for later)

This project hasn't been deployed yet. When it is:

- Set `APP_URL` and `AUTH_URL` to the public URL. Auth.js rejects the host without
  `AUTH_URL`.
- Add the production redirect URI to the OAuth client.
- Set `LLM_ALLOW_PRIVATE_HOSTS=false` so users can't point the server at internal
  addresses.
- Run the worker as its own long-running process next to the web app.
- Apply migrations with `prisma migrate deploy`.
- Outside Testing mode, Google requires restricted-scope verification (including a
  security assessment) for `gmail.readonly`.

## Where things are

| Path             | What it holds                                                                 |
| ---------------- | ----------------------------------------------------------------------------- |
| `src/app`        | Routes. `(app)` holds the signed-in screens and `entrar` is the sign-in page. |
| `src/components` | UI, by screen, plus `ui/` primitives.                                         |
| `src/server`     | Auth, Gmail (read-only), LLM providers, analysis, jobs, queries.              |
| `worker/`        | The worker's entry point.                                                     |
| `prompts/`       | Versioned LLM prompts.                                                        |
| `evals/`         | Labeled made-up inboxes that score the prompts on a model you pick.           |
| `src/demo`       | The browser-only demo at `/demo` and `/demo-free`.                            |
| `tests/guards`   | The privacy and read-only guard tests.                                        |
| `prisma/`        | Schema, migrations and the demo seed.                                         |
| `tests/db`       | Database tests.                                                               |
| `tasks/`         | The PRD and the task list, with the decisions made along the way.             |
