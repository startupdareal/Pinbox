# Kickoff prompt for Claude Code: build the Pinbox MVP

Paste the prompt below into Claude Code. Run it from an empty project folder (or a new repo) that contains `tasks/0001-prd-pinbox-mvp.md`.

---

You're building **Pinbox**, a read-only Gmail digest SaaS. The full spec is in `tasks/0001-prd-pinbox-mvp.md`. Read it completely before doing anything else.

Design reference (screens, copy, colors): https://claude.ai/code/artifact/cbeec7cf-d9a7-4356-ba30-f0de24150848
If you can't open that link, use section 6 of the PRD (Design Considerations) for colors, type, spacing and copy. All UI copy is Brazilian Portuguese (pt-BR).

## How to work

1. **Plan first, no code yet.** Propose:
   - a tech stack. My default, unless you have a strong reason to choose otherwise: Next.js + TypeScript, Postgres via Prisma, a background job queue for sync and LLM work, and Tailwind using the PRD's design tokens.
   - a folder structure.
   - the list of environment variables needed: Google OAuth client, database, encryption key, and so on.

   Wait for me to approve before continuing.
2. **Generate a task list.** Save it as `tasks/tasks-0001-prd-pinbox-mvp.md`:
   - parent tasks, each with numbered sub-tasks and checkboxes;
   - a "Relevant Files" section listing the files you expect to create.

   Suggested order of parent tasks:
   1. Project setup, database schema, design tokens and the shared sidebar layout
   2. Google sign-in (OAuth with `gmail.readonly`) and encrypted token storage
   3. LLM gateway (one interface, provider adapters, JSON-schema validation) and the Settings → LLM connection screen
   4. Gmail sync: first 30-day import and ongoing history sync, with a read-only guard test
   5. Classification and summaries (prompts in versioned files)
   6. Board screen: notes, filters, daily summary, skipped strip and feedback buttons
   7. Conversation summary screen
   8. Contacts screen
   9. Custom boards
   10. The remaining Settings sections, disconnect, and polish (accessibility, mobile layout)

   Wait for me to approve the task list.
3. **Build one sub-task at a time.** After each sub-task:
   - run the tests;
   - check it off in the task list;
   - stop and tell me what changed.

   When a parent task is complete, commit with a clear message.
4. **Hard rules. Never break these:**
   - Only call **read** endpoints of the Gmail API. Write a test early that fails if any send, modify, trash, delete, label or insert call exists in the code (PRD requirement 8).
   - Never log email bodies, OAuth tokens or API keys. Encrypt tokens and keys at rest.
   - Don't commit secrets. Use `.env.local` and keep an `.env.example` with placeholder values.
   - When the PRD's Open Questions affect what you're building, pick the simplest reasonable option, write it down in the task list, and tell me.
5. **Local testing:** use a Google Cloud OAuth client in "Testing" mode with my account added as a test user. Production needs Google's restricted-scope verification (PRD section 7). That is out of scope for now.

Start with step 1.
