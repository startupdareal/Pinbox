// Writes the fake board from prisma/seed-data.ts for the user voce@suaempresa.com.br.
// Run with `pnpm db:seed`. Safe to run again: it replaces only that user's data.
// Refuses anything but a local database, so it can't touch shared or production data.

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { cardChars } from "../src/server/notes/chars";
import type { CalendarEventStatus } from "../src/generated/prisma/enums";
import {
  buildSeed,
  SEED_PROMPT_VERSION,
  SEED_TIME_ZONE,
  SEED_USER_EMAIL,
  type SeedEvent,
} from "./seed-data";

const HOUR = 3_600_000;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
// PRD req. 36: obvious no-reply senders aren't contacts.
const NO_REPLY = /^(no-?reply|notifications?|calendar-noreply|mailer-daemon)@|noreply/i;

export function assertLocalDatabase(url: string | undefined): string {
  if (!url) throw new Error("DATABASE_URL is missing. Copy .env.example to .env.local.");
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed in production.");
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to seed a non-local database (host: ${host}).`);
  }
  return url;
}

export type SeedSummary = {
  userId: string;
  threads: number;
  notesOnBoard: number;
  skipped: number;
  contacts: number;
  calendarEvents: number;
  llmCalls: number;
};

export async function seed(db: PrismaClient, now = new Date()): Promise<SeedSummary> {
  const data = buildSeed(now);

  return db.$transaction(
    async (tx) => {
      // Start clean for the seed user only. Everything it owns cascades.
      await tx.user.deleteMany({ where: { email: SEED_USER_EMAIL } });

      const user = await tx.user.create({
        data: {
          email: SEED_USER_EMAIL,
          name: "Você",
          settings: { create: { timeZone: SEED_TIME_ZONE } },
          googleAccount: {
            create: {
              googleSub: "seed-google-sub",
              email: SEED_USER_EMAIL,
              scope: "openid email profile https://www.googleapis.com/auth/gmail.readonly",
              historyId: 100_000n,
              firstSyncStartedAt: new Date(now.getTime() - 60 * 60_000),
              firstSyncCompletedAt: new Date(now.getTime() - 50 * 60_000),
              lastSyncedAt: new Date(now.getTime() - 2 * 60_000),
            },
          },
          // A local model needs no key, so the seed holds no fake secrets.
          llmConnection: {
            create: {
              provider: "OLLAMA",
              model: "llama3.1",
              baseUrl: "http://localhost:11434",
              status: "CONNECTED",
              lastCheckedAt: now,
            },
          },
        },
      });

      // Contacts, collected while writing messages.
      const contacts = new Map<
        string,
        { name: string; lastEmailAt: Date; emailsFromUser: number; threadIds: Set<string> }
      >();
      const touch = (
        person: { name: string; email: string },
        at: Date,
        fromUser: boolean,
        threadId: string,
      ) => {
        if (person.email === SEED_USER_EMAIL || NO_REPLY.test(person.email)) return;
        const entry = contacts.get(person.email) ?? {
          name: person.name,
          lastEmailAt: at,
          emailsFromUser: 0,
          threadIds: new Set<string>(),
        };
        if (at > entry.lastEmailAt) entry.lastEmailAt = at;
        if (fromUser) entry.emailsFromUser += 1;
        entry.threadIds.add(threadId);
        contacts.set(person.email, entry);
      };

      const threadIdsByGmailId = new Map<string, string>();
      let historyId = 90_000n;

      for (const seedThread of data.threads) {
        const messages = [...seedThread.messages].sort((a, b) => +a.sentAt - +b.sentAt);
        const inbound = messages.filter((m) => !m.isFromUser);
        const lastInboundAt = inbound.at(-1)?.sentAt ?? null;
        const last = messages.at(-1)!;
        historyId += 10n;
        const analyzed =
          seedThread.analysisState === "DONE" || seedThread.analysisState === "FAILED";

        const thread = await tx.thread.create({
          data: {
            userId: user.id,
            gmailThreadId: seedThread.gmailThreadId,
            subject: seedThread.subject,
            messageCount: messages.length,
            firstMessageAt: messages[0].sentAt,
            lastMessageAt: last.sentAt,
            lastInboundAt,
            userReplied: last.isFromUser && lastInboundAt !== null,
            historyId,
            analyzedHistoryId: analyzed ? historyId : null,
            analysisState: seedThread.analysisState,
            analysisAttempts: seedThread.analysisState === "FAILED" ? 2 : analyzed ? 1 : 0,
          },
        });
        threadIdsByGmailId.set(seedThread.gmailThreadId, thread.id);

        await tx.messageMeta.createMany({
          data: messages.map((m) => ({
            userId: user.id,
            threadId: thread.id,
            gmailMessageId: m.gmailMessageId,
            sentAt: m.sentAt,
            fromName: m.from.name,
            fromEmail: m.from.email,
            toAddresses: m.to.map(({ name, email }) => ({ name, email })),
            ccAddresses: m.cc.map(({ name, email }) => ({ name, email })),
            labelIds: m.labelIds,
            isFromUser: m.isFromUser,
            attachmentNames: m.attachmentNames,
          })),
        });
        for (const m of messages) {
          for (const person of [m.from, ...m.to, ...m.cc])
            touch(person, m.sentAt, m.isFromUser, thread.id);
        }

        const note = seedThread.note;
        if (note) {
          // The user acted an hour after the last message; the AI ran two minutes after it.
          const actedAt = new Date(last.sentAt.getTime() + HOUR);
          const analyzedAt = new Date(last.sentAt.getTime() + 2 * 60_000);
          const card = cardChars(note);
          const created = await tx.note.create({
            data: {
              userId: user.id,
              threadId: thread.id,
              llmCategory: note.llmCategory,
              category: note.category,
              skipReason: note.skipReason,
              actionKind: note.actionKind,
              title: note.title,
              summary: note.summary,
              task: note.task,
              dueDate: note.dueDate,
              output: note.output ?? undefined,
              status: note.status,
              override: note.override,
              threadChars: note.threadChars,
              cardChars: card,
              promptVersion: analyzed ? SEED_PROMPT_VERSION : null,
              llmProvider: "OLLAMA",
              llmModel: "llama3.1",
              sortAt: last.sentAt,
              statusChangedAt: note.status === "OPEN" ? null : actedAt,
              createdAt: analyzedAt,
            },
          });
          const feedback = (
            kind: "DONE" | "REJECTED" | "NOT_IMPORTANT",
            category = note.category,
          ) =>
            tx.feedbackEvent.create({
              data: {
                userId: user.id,
                threadId: thread.id,
                kind,
                category,
                reasons: kind === "REJECTED" ? note.rejectReasons : [],
                createdAt: actedAt,
              },
            });
          if (note.status === "DONE") await feedback("DONE");
          if (note.status === "REJECTED") await feedback("REJECTED");
          if (note.override === "NOT_IMPORTANT") await feedback("NOT_IMPORTANT", note.llmCategory);

          // The Agenda (PRD 0002 req. 41–42): the AI's events, plus one for the due date.
          const events: (Omit<SeedEvent, "status"> & { status: CalendarEventStatus })[] = [
            ...note.events,
          ];
          if (note.dueDate) {
            events.push({
              title: note.title.slice(0, 60),
              start: note.dueDate,
              end: note.dueDate,
              allDay: true,
              location: null,
              participants: [],
              status: "DEADLINE",
              reason: "O e-mail tem uma data limite.",
            });
          }
          for (const event of events) {
            await tx.calendarEvent.create({
              data: {
                userId: user.id,
                threadId: thread.id,
                noteId: created.id,
                title: event.title,
                start: event.start,
                end: event.end,
                allDay: event.allDay,
                location: event.location,
                participants: event.participants,
                status: event.status,
                reason: event.reason,
              },
            });
          }

          // One classify call per analysis; a failed one is two invalid answers (D44).
          const attempts = seedThread.analysisState === "FAILED" ? 2 : 1;
          for (let attempt = 0; attempt < attempts; attempt += 1) {
            const ok = seedThread.analysisState !== "FAILED";
            const chars = note.threadChars || messages.length * 1650;
            await tx.llmCall.create({
              data: {
                userId: user.id,
                threadId: thread.id,
                purpose: "CLASSIFY",
                provider: "OLLAMA",
                model: "llama3.1",
                tokensIn: Math.ceil(chars / 3) + 900,
                tokensOut: ok ? Math.ceil(card / 3) + 150 : 400,
                latencyMs: 1800 + (chars % 2400),
                ok,
                createdAt: analyzedAt,
              },
            });
          }
        }
      }

      for (const [email, entry] of contacts) {
        const company = data.companies[email];
        await tx.contact.create({
          data: {
            userId: user.id,
            email,
            name: entry.name,
            company: company ?? null,
            companySource: company ? "DOMAIN" : null,
            lastEmailAt: entry.lastEmailAt,
            emailsFromUser: entry.emailsFromUser,
            threads: {
              create: [...entry.threadIds].map((threadId) => ({
                threadId,
                lastSeenAt: entry.lastEmailAt,
              })),
            },
          },
        });
      }
      for (const extra of data.extraContacts) {
        await tx.contact.create({
          data: {
            userId: user.id,
            email: extra.person.email,
            name: extra.person.name,
            company: extra.person.company ?? null,
            companySource: extra.person.company ? "DOMAIN" : null,
            lastEmailAt: extra.lastEmailAt,
            emailsFromUser: extra.emailsFromUser,
          },
        });
      }

      await tx.customBoard.create({
        data: {
          userId: user.id,
          name: data.customBoard.name,
          goal: data.customBoard.goal,
          buildState: "READY",
          builtAt: now,
          pins: {
            create: data.customBoard.pins.map((pin) => ({
              threadId: threadIdsByGmailId.get(pin.gmailThreadId)!,
              score: pin.score,
              promptVersion: "board-relevance.v1",
            })),
          },
        },
      });

      // The other LLM calls Stats counts: the daily summary and the custom board.
      for (const [purpose, tokensIn, tokensOut, latencyMs] of [
        ["DAILY_SUMMARY", 2400, 220, 6100],
        ["BOARD_NAME", 300, 20, 1200],
        ["BOARD_RELEVANCE", 3800, 420, 7400],
      ] as const) {
        await tx.llmCall.create({
          data: {
            userId: user.id,
            purpose,
            provider: "OLLAMA",
            model: "llama3.1",
            tokensIn,
            tokensOut,
            latencyMs,
            ok: true,
            createdAt: new Date(now.getTime() - HOUR),
          },
        });
      }

      const notes = data.threads.flatMap((t) => (t.note ? [t.note] : []));
      const notesOnBoard = notes.filter(
        (n) => n.category !== "SKIPPED" && n.status === "OPEN",
      ).length;
      const skipped = notes.filter((n) => n.category === "SKIPPED").length;
      const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: SEED_TIME_ZONE }).format(now);
      await tx.dailySummary.create({
        data: {
          userId: user.id,
          date: new Date(`${localDay}T00:00:00Z`),
          periodStart: data.dailySummary.periodStart,
          periodEnd: now,
          text: data.dailySummary.text,
          onBoardCount: notesOnBoard,
          skippedCount: skipped,
          promptVersion: "daily-summary.v1",
        },
      });

      return {
        userId: user.id,
        threads: data.threads.length,
        notesOnBoard,
        skipped,
        contacts: contacts.size + data.extraContacts.length,
        calendarEvents: await tx.calendarEvent.count({ where: { userId: user.id } }),
        llmCalls: await tx.llmCall.count({ where: { userId: user.id } }),
      };
    },
    { timeout: 60_000 },
  );
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: DATABASE_URL may already be set.
  }
  const url = assertLocalDatabase(process.env.DATABASE_URL);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const summary = await seed(db);
    console.log(
      `Seeded ${SEED_USER_EMAIL}: ${summary.threads} threads, ${summary.notesOnBoard} notes on the board, ` +
        `${summary.skipped} skipped, ${summary.contacts} contacts, 1 custom board, ` +
        `${summary.calendarEvents} calendar events, ${summary.llmCalls} LLM calls.`,
    );
  } finally {
    await db.$disconnect();
  }
}

// Run only when executed directly (`tsx prisma/seed.ts`), not when imported by tests.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("prisma/seed.ts")) {
  main().catch((error: unknown) => {
    // A refused connection is an AggregateError with an empty message; name it instead.
    const err = error as { message?: string; code?: string; errors?: { code?: string }[] };
    const code = err.code ?? err.errors?.[0]?.code;
    const message = err.message || code || String(error);
    console.error(
      code === "ECONNREFUSED"
        ? "Can't reach Postgres. Start it with `pnpm db:up`, then run `pnpm db:migrate`."
        : message,
    );
    process.exit(1);
  });
}
