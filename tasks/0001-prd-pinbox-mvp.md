# PRD: Pinbox MVP — your Gmail, summed up on sticky notes

- **Document:** 0001-prd-pinbox-mvp
- **Status:** Draft for review
- **Date:** December 9, 2026
- **Audience:** Junior developers building the first version
- **Design:** Pinbox design canvas — https://claude.ai/code/artifact/cbeec7cf-d9a7-4356-ba30-f0de24150848

---

## 1. Introduction / Overview

Pinbox is a web app (SaaS) for busy professionals who get too much email. The user signs in with their Google account. Pinbox reads their Gmail inbox, works out which emails actually matter, and shows each one as a **sticky note** ("post-it") on a board. Each note has a short summary, so the user can catch up without opening every email.

Pinbox is **read-only**. It never sends, replies to, deletes, archives, moves, labels or marks emails as read in Gmail. Every action the user takes in Pinbox stays inside Pinbox.

Everything "smart" in Pinbox comes from a large language model (LLM) that the user connects in Settings: picking important emails, writing summaries, sorting emails into categories and building custom boards.

**The problem:** professionals spend a lot of time scanning their inbox to find the few emails that need them, and they still miss requests, deadlines and forms that are buried in long threads.

**The goal:** give the user a single board that shows, at a glance, what needs a reply, what needs some other action, what has a deadline and what is just good to know. The board is up to date without the user ever opening Gmail.

**UI language:** the interface copy is Brazilian Portuguese (pt-BR), as in the design. This document is in English.

---

## 2. Goals

1. A new user can go from "Entrar com Google" to a board with their first sticky notes in **under 5 minutes**, once an LLM is connected.
2. Show only the emails that need the user, in four clear categories, and keep everything else out of the way (**Skipped**).
3. Let the user understand any important email thread **in under 30 seconds** by reading its summary instead of the whole thread.
4. Let the user build **custom boards** for a goal they describe in their own words (for example "follow everything about my apartment move in January").
5. Never change anything in the user's Gmail account.
6. Let the user bring their own LLM provider and key, so the AI features work with the model they choose.

---

## 3. User Stories

**Sign-in and setup**

- As a busy professional, I want to sign in with my Google account, so that I don't need a new password and Pinbox can find my inbox right away.
- As a privacy-conscious user, I want to see exactly what Pinbox can and can't do with my Gmail before I connect it, so that I trust it.
- As a user, I want to connect the AI provider I already use (or a local model), so that the AI features work and I control where my email text goes.

**Daily use**

- As a user, I want to open Pinbox in the morning and read one short paragraph about what came in since yesterday, so that I know how my day looks.
- As a user, I want emails that need my reply shown as bright sticky notes, so that I never leave someone waiting.
- As a user, I want emails that need an action that isn't a reply (fill in a form, download a file, sign a document) shown separately, with the exact task written on the note, so that I don't mistake them for FYI emails.
- As a user, I want deadlines to show their due date on the note, so that I can plan around them.
- As a user, I want to filter the board by category, so that I can focus on one kind of work at a time.
- As a user, I want to see how many emails were skipped and why (newsletters, notifications, receipts, promotions), so that I trust that nothing important was hidden.

**Understanding a conversation**

- As a user, I want a summary page for each important thread, with what's waiting on me, key dates, a one-line recap of each message and who is involved, so that I can act without reading the whole thread.
- As a user, I want to know why Pinbox flagged a thread, so that I can trust or correct its judgement.
- As a user, I want a link to the original thread in Gmail, so that I can reply there myself.

**Contacts**

- As a user, I want a list of the people I email, with when I last heard from them and what's still open with each one, so that I can see where each relationship stands.

**Custom boards**

- As a user, I want to press + and describe in plain language what I'm organizing, so that Pinbox builds a board with only the emails related to that goal.
- As a user, I want new emails related to that goal to show up on that board automatically.

**Settings**

- As a user, I want to turn categories on or off, so that only the kinds of notes I care about reach my board.
- As a user, I want to choose how often the board updates and when my daily summary is ready.
- As a user, I want to disconnect Gmail at any time.

---

## 4. Functional Requirements

Requirements are grouped by screen. "The system must" means the requirement is mandatory for the MVP. Screen names match the artboards on the design canvas.

### 4.1 Sign-in with Google (screen: "Login — Entrar com Google")

1. The system must let users sign in only with Google OAuth 2.0 / OpenID Connect. There is no email-and-password sign-up.
2. During sign-in, the system must request these scopes, and no others: `openid`, `email`, `profile` and `https://www.googleapis.com/auth/gmail.readonly`. Sign-in and Gmail access must happen on the same Google consent screen, so the user approves only once.
3. After sign-in, the system must identify the user's Gmail address from the Google account and start the first sync without asking the user for anything else.
4. The system must store the Google refresh token encrypted at rest. It must never send the token to the browser.
5. If the user declines the Gmail permission on Google's consent screen, the system must show a message explaining that Pinbox needs read-only access to work, with a button to try again.
6. The login page must show, before sign-in:
   - what Pinbox can do: read emails to summarize them, and see senders and recipients to build contacts;
   - what it never does: send, reply, forward, delete, archive, move, add labels or mark as read.
7. The "Entrar com Google" button must follow Google's sign-in branding guidelines: use the official Google "G" logo and an allowed button color. The design uses the dark (black) style.

### 4.2 Gmail sync

8. The system must only call **read** endpoints of the Gmail API: listing and getting messages and threads, and reading history. No code path may call endpoints that send, modify, trash, delete, add labels to or import messages. Add an automated test that fails if any such call is added.
9. **First sync:** after sign-in, the system must import threads that had activity in the **last 30 days** and process them (section 4.3). The first notes should appear on the board as soon as they are ready, not only when the whole import finishes.
10. **Ongoing sync:** the system must fetch new activity using the Gmail history API (`users.history.list`), at the frequency chosen in Settings: every 15 minutes, every hour (default) or twice a day.
11. The system must treat a **thread** (not a single message) as the unit that becomes a sticky note. When a new message arrives in a thread that already has a note, the system must update that note instead of creating a second one.
12. Before sending an email to the LLM, the system must strip quoted replies, signatures and HTML. If a thread is still too long for the model, it must keep the most recent messages and cut the oldest first.
13. The system must not download or analyze attachments in the MVP. It may read attachment **names** to help write tasks such as "download the PDF".

### 4.3 AI classification and summaries

14. AI features must only run when a working LLM connection exists (section 4.9). Until then:
    - the board shows an empty state that explains why and links to Settings;
    - sync still runs, so emails can be processed as soon as the LLM is connected.
15. For each new or updated thread, the system must ask the LLM to return **one** category:

    | Category (UI label) | Meaning | Note color |
    |---|---|---|
    | Needs reply (*Precisa responder*) | Someone asked the user a question or asked them for something, and expects a reply | Lime `#E0FF00` |
    | Needs action (*Precisa de ação*) | The user must do something that is not a reply: fill in a form, download a file, sign a document, pay something, book something | White `#FFFFFF` |
    | Deadline (*Prazo*) | The email has a due date, expiry or price change that matters to the user | Cream `#FCF7F0` |
    | Good to know (*Para saber*) | A relevant update that asks nothing of the user | Gray `#F3F3F3` |
    | Skipped (*Ignorado*) | Newsletter, notification, receipt, promotion or anything not important | Not shown on the board |

16. When a thread fits more than one category, the system must pick the first one that applies, in this order: Needs reply → Needs action → Deadline → Good to know. If there is also a due date, it must still be saved and shown on the note.
17. For Skipped threads, the system must also record the reason: Newsletter, Notification, Receipt, Promotion or Other.
18. For every non-skipped thread, the LLM must return a JSON object with these fields:
    - `category`
    - `title`: at most 60 characters
    - `summary`: at most 220 characters
    - `task`: Needs action only, at most 60 characters, for example "preencher o formulário de inscrição"
    - `due_date`: ISO date or `null`
    - `waiting_on_you`: a list of requests, each with a short text and the date it was asked
    - `key_dates`: a list of a date plus a label
    - `timeline`: one line per message, with sender, date and a one-sentence gist
    - `why_flagged`: one to three short reasons
19. The system must validate the LLM's response against a JSON schema. If it is invalid, the system must retry once. If the retry also fails, the system must show the thread as a gray note titled with the email subject, with the text "Não foi possível resumir" and a link to Gmail.
20. All AI-generated text must be written in the language chosen in Settings (default: Português (Brasil)).
21. The system must store the LLM's output (title, summary and the other fields), so that the board loads without calling the LLM again.

### 4.4 Board (screen: "Quadro")

22. The board must show the date and a **daily summary card**: one paragraph written by the LLM about what arrived since the last daily summary, plus two counts, "No seu quadro" (notes on the board) and "Ignorados" (skipped).
23. The daily summary must be generated at the time chosen in Settings (default 08:00, in the user's time zone).
24. The board must show filter buttons with counts: All, Needs reply, Needs action, Deadlines, Good to know. Exactly one filter is active at a time, and All is the default.
25. Each note must show:
    - the category tag; for Deadline notes the tag shows the due date ("Prazo 14/12");
    - relative time ("há 2 h", "Ontem");
    - title and summary;
    - for Needs action notes, a "A fazer:" line with the task;
    - the sender's initials, sender name and company;
    - the number of emails in the thread;
    - a "Ler resumo" link to the conversation summary.
26. Notes must be ordered newest first within the active filter.
27. A **search field** must filter notes by title, summary and person name as the user types.
28. The bottom of the board must show the **skipped strip**: the total skipped, with chips counting each reason, and a "Ver ignorados" button that opens a simple list of skipped threads (subject, sender, reason).
29. A note must leave the board automatically when:
    - Needs reply: the user has sent a reply in that thread (detected from the thread's messages during sync);
    - Deadline: the due date has passed by more than 1 day;
    - Good to know: it is older than 7 days.
30. Each note must have two feedback buttons, and every click must be saved (it feeds the "importance accuracy" metric in section 8):
    - "Não é importante": moves the note to Skipped.
    - "Concluído": removes the note from the board.
31. In the skipped list, each item must have a "Deveria estar no quadro" button that moves the thread to the board. This click must also be saved.

### 4.5 Conversation summary (screen: "Resumo da conversa")

32. The page must show the category tag, the title, and the thread's details: number of emails, number of people, date range and time of the last message.
33. The page must show these sections, using the stored LLM output:
    - "Em resumo": the summary, in a lime card;
    - "Esperando por você": what the user has been asked to do, each with the date it was asked;
    - "Datas importantes";
    - "Como a conversa foi": one line per message, oldest first.
34. The sidebar of the page must show:
    - "Pessoas nesta conversa": name, role or company when known, and how many replies came from the user;
    - "Por que está no seu quadro": the `why_flagged` reasons;
    - a link "Ver os e-mails originais no Gmail" that opens the thread in Gmail in a new tab: `https://mail.google.com/mail/u/0/#all/<threadId>`.
35. Sections with no data (for example, no key dates) must be hidden, not shown empty.

### 4.6 Contacts (screen: "Contatos")

36. The system must build contacts from the `From`, `To` and `Cc` headers of synced messages. It must exclude the user's own address and obvious no-reply addresses (for example `no-reply@`, `noreply@`, `notifications@`).
37. The contacts table must have these columns:
    - Contact: initials, name and email;
    - Company: from the email domain, or from the LLM when it is clear from the thread;
    - Last email: relative date;
    - Threads: count;
    - Open topic: the title of the most recent open note with that person, linking to its summary;
    - Status.
38. Status must be one of these, using the same colors as the notes:
    - "Esperando por você": an open Needs reply note;
    - "Precisa de ação";
    - "Prazo dd/mm";
    - "Em dia": no open notes;
    - "Sem contato": no email in the last 30 days with someone the user had emailed at least 3 times before.
39. The page must offer a search field (name, company, topic) and filter buttons with counts for each status.
40. The table must scroll sideways on narrow screens instead of squashing columns.

### 4.7 Custom boards (screen: "Novo quadro personalizado")

41. Every sidebar must have a "Meus quadros" section with a **+** button (lime, 44×44 px, accessible label "Criar quadro personalizado"), followed by the user's custom boards by name.
42. Pressing + must open the empty state with:
    - the question "O que estamos organizando aqui?";
    - a text box where the user writes their goal in natural language, between 10 and 500 characters;
    - three example goals the user can click to fill the box;
    - a "Montar quadro" button, disabled while the box is empty.
43. When the user presses "Montar quadro", the system must:
    1. ask the LLM for a short board name, at most 4 words;
    2. ask the LLM to score how related each synced non-skipped thread from the last 30 days is to the goal, from 0 to 1;
    3. pin every thread that scores **0.6 or higher** to the custom board.
44. The built board must show:
    - a "Quadro personalizado" tag, the board name and the goal text;
    - a line with how many emails were found;
    - the pinned notes, using the same note layout as the main board;
    - an "Editar objetivo" button.
45. Every new or updated thread from sync must also be scored against each active custom board and pinned when it scores 0.6 or higher.
46. Editing the goal must re-run the matching. Threads that no longer match must be removed from that board.
47. A thread can appear on the main board and on any number of custom boards at the same time.
48. If no thread matches, the board must say so and explain that new matching emails will appear automatically.
49. Users must be able to rename and delete a custom board. Deleting a board never deletes emails or notes on the main board.

### 4.8 Settings (screen: "Configurações")

50. A **gear icon** button (44×44 px, accessible label "Configurações") must sit next to the Pinbox logo in every sidebar and open Settings.
51. **Conta:** show the connected Gmail address, how it is connected ("Conectado com Google · somente leitura") and a "Desconectar Gmail" button. Disconnecting must:
    - ask for confirmation;
    - revoke the Google token;
    - stop sync;
    - delete the user's stored email data within 30 days (see Open Questions).
52. **O que vira post-it:** one on/off switch for each category (Needs reply, Needs action, Deadlines, Good to know, all on by default), plus "Newsletters e promoções" (off by default). Turning a category off sends those threads to Skipped. Turning "Newsletters e promoções" on puts newsletter and promotion threads on the board as Good to know notes.
53. **Atualização e resumo:** a dropdown for sync frequency (15 min / 1 hour / twice a day) and a dropdown for the daily summary time (07:00, 08:00, 09:00, 18:00).
54. **Idioma e região:** the language for AI summaries (Português (Brasil) by default; English and Español also available) and the time zone (default: from the browser).
55. Changes must save automatically and show a short confirmation ("Salvo").

### 4.9 LLM connection (Settings section: "Conexão com IA (LLM)")

56. The user must be able to choose one provider:

    | Provider (UI label) | Fields shown |
    |---|---|
    | Anthropic (Claude) | Model, API key |
    | OpenAI | Model, API key |
    | Google (Gemini) | Model, API key |
    | Azure OpenAI | Server address, deployment name, API key |
    | Local (Ollama) | Server address, model; the key is optional |
    | Compatível com OpenAI (URL própria) | Server address, model, API key |

57. The section must show a status chip: "Não configurado", "Testando…", "Conectado" or "Erro".
58. "Testar conexão" must send one small test request to the provider. On success, the chip shows "Conectado". On failure, it shows "Erro" and a plain-language reason: wrong key, model not found, server unreachable, or rate limited.
59. "Salvar conexão" must run the same test and save the settings only if it passes.
60. API keys must be encrypted at rest. After saving, the key must never be sent back to the browser. The UI shows only the last 4 characters (for example `••••••••a1b2`), and the user can replace it.
61. The section must list the features that use the connection, each with "Ativo" or "Aguardando conexão":
    - detecting important emails;
    - note and conversation summaries;
    - the daily summary;
    - custom boards.
62. The section must show this privacy notice: to create summaries, email text is sent to the chosen provider, and a local model keeps everything inside the user's own infrastructure.
63. If the provider starts failing later (for example, an expired key), the system must:
    - keep the existing notes;
    - queue new threads for later processing;
    - show a banner on the board linking to Settings.
64. All LLM calls must go through **one internal module** (an "LLM gateway") with a single interface: send a prompt and a JSON schema, get validated JSON back. Adding a provider must not require changes anywhere else in the code.

### 4.10 Shared layout and navigation

65. Every signed-in screen must use the same sidebar:
    - Pinbox logo and gear icon;
    - "Quadro" and "Contatos";
    - "Meus quadros" with the + button and the custom boards;
    - at the bottom, the connected inbox address with a "Somente leitura" badge.
66. The active item in the sidebar must show a 4 px orange (`#FF6422`) bar and bold text.
67. On screens narrower than about 800 px, the sidebar must stack above the content instead of sitting beside it.

---

## 5. Non-Goals (Out of Scope for the MVP)

- Sending, replying, forwarding, drafting, archiving, deleting, labeling or marking emails as read in Gmail. Pinbox stays read-only.
- Email providers other than Gmail (Outlook, iCloud, IMAP).
- More than one Gmail account per Pinbox user.
- Shared boards, teams or Google Workspace admin installs.
- Reading the contents of attachments.
- Push notifications or a daily summary sent by email.
- Native mobile apps. The web app must work on a phone browser, but there is no app-store app.
- Pinbox-provided AI (an LLM included in a paid plan). In the MVP the user brings their own provider.
- Billing, plans and payments.
- Calendar integration (for example, adding deadlines to Google Calendar).

---

## 6. Design Considerations

- **Source of truth:** the design canvas linked at the top of this document. It has 6 screens: Board, Conversation summary, Contacts, Login, Custom board (empty and built states) and Settings. Several are clickable prototypes (use Play).
- **Design system:** Coderhouse UI Library.
  - Colors: lime `#E0FF00` (primary, always with black text), orange `#FF6422` (accent bars, link underlines), cream `#FCF7F0`, purple `#8443D8` (call to action only), and grays `#F9F9F9`, `#F3F3F3`, `#E8E8E8`, `#DDDDDD`, `#D1D1D1`.
  - Type: Graphik for headings, Inter for everything else.
  - Spacing: an 8-point grid.
  - Shape: 12 px corner radius.
  - Shadows: only for floating surfaces such as notes and cards.
- **Graphik license:** Graphik is a commercial font. Until a license is bought, headings fall back to Inter.
- **Sticky notes:** each note is tilted slightly (between −1° and +1°) to feel like a real post-it. Add a setting to turn the tilt off, and respect `prefers-reduced-motion`.
- **Accessibility:**
  - Use real `<button>`, `<a>` and `<label>` elements.
  - Icon-only buttons (+, gear) need an `aria-label`.
  - Toggles use `role="switch"` with `aria-checked`.
  - Text contrast must be at least 4.5:1. Don't use gray `#8C8C8C` for small text.
  - Touch targets must be at least 44 px.
- **Copy:** all UI text is pt-BR (see the design for exact wording). Dates use DD/MM and money uses R$ with Brazilian number formatting (R$ 2.450).
- **Google sign-in button:** drop the official "G" logo from Google's branding kit into the placeholder in the design.

---

## 7. Technical Considerations

- **Google verification (important for the timeline):** `gmail.readonly` is a **restricted** Gmail scope. Before going public, Pinbox must pass Google's restricted-scope OAuth verification. Because Pinbox processes Gmail data on its own servers, it also needs a yearly third-party security assessment (CASA). This takes weeks, so start early. Until it passes, the app works only for test users added in the Google Cloud console.
- **Suggested architecture:** this is a suggestion, not a requirement; confirm with the tech lead.
  - **Web app:** a single-page app or a server-rendered app.
  - **API server:** handles authentication, tokens, settings and board data.
  - **Background workers:** run sync and LLM processing through a job queue.
  - **Database:** a relational database (for example Postgres).
- **Data model (main tables):**
  - `users`, `google_accounts` (encrypted tokens), `llm_connections` (encrypted key)
  - `threads` (Gmail `threadId`, subject, last message time)
  - `notes` (thread, category, LLM output as JSON, status)
  - `contacts`, `custom_boards`, `custom_board_pins` (board, thread, score)
  - `feedback_events`, `settings`
- **Store as little as possible:** keep the LLM output and the metadata the UI needs (sender, dates, subject). Fetch email bodies from Gmail only while processing; do not store them long-term.
- **Idempotency:** processing the same Gmail history event twice must not create duplicate notes. Use `threadId` plus the last processed `historyId`.
- **Rate limits:** respect Gmail API quotas and the LLM provider's rate limits. Retry with exponential backoff.
- **LLM cost:** the user pays their provider directly. Keep prompts short: send only the cleaned messages from section 4.2, and process threads in batches where possible.
- **Prompts:** keep prompts in versioned files, not inline strings. Store the prompt version with each note, so results can be traced and improved.
- **Security:**
  - Encrypt tokens and keys with a key management service.
  - Never log email bodies or API keys.
  - Protect all endpoints with the user's session.
- **Testing:**
  - unit tests for the LLM gateway and the JSON schema validation;
  - a test that fails if any non-read Gmail endpoint is called (requirement 8);
  - a small labeled set of real-looking (fake) threads to check classification quality before each prompt change.

---

## 8. Success Metrics

These targets are proposals for the first 3 months after launch. Confirm them before launch.

| Metric | How to measure | Proposed target |
|---|---|---|
| **Activation** | % of users who sign in with Google, connect an LLM and see at least one note, within 24 hours of sign-up | ≥ 60% |
| **Time to first board** | Median time from sign-in to the first note on the board (with an LLM already connected) | < 5 minutes |
| **Daily use** | % of activated users who open the board on at least 3 of 5 workdays, measured in their 4th week | ≥ 40% |
| **Importance accuracy: precision** | "Não é importante" clicks ÷ notes shown | ≤ 10% |
| **Importance accuracy: recall** | "Deveria estar no quadro" clicks ÷ notes shown | ≤ 5% |
| **Time saved** | In-app survey after 2 weeks: "How much time does Pinbox save you per day?" | Median ≥ 20 minutes |

Requirements 30 and 31 add the feedback buttons that the accuracy metrics need.

---

## 9. Open Questions

1. **Data retention:** how long do we keep summaries and metadata? How fast must data be deleted after "Desconectar Gmail"? This document assumes 30 days; legal review is needed (LGPD in Brazil).
2. **Empty state without an LLM:** what does the board show before the user connects an LLM? There is no design yet. Should we offer a hosted default model later?
3. **"Concluído" and "Não é importante" buttons:** these are not in the design yet. Where should they sit on the note?
4. **First sync window:** is 30 days right? Some users may want more history for custom boards.
5. **Renaming and deleting custom boards:** this needs a design, for example a menu on the board header.
6. **Relevance threshold:** is 0.6 right for custom boards? It may need tuning after testing with real inboxes.
7. **Skipped list screen:** "Ver ignorados" opens a list that has no design yet.
8. **Error state for the LLM connection:** the "Erro" chip and its messages need a design.
9. **Product name:** "Pinbox" is a working name. Check trademarks before launch.
10. **Google verification:** who owns the restricted-scope verification and the security assessment, and when does it start?
