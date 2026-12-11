import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { applyLlmCompanies, saveThreadContacts, threadPeople } from "./extract";

// One-off (task 8.1): builds contacts for threads saved before contact extraction
// existed, from the stored message headers. Safe to run again: each thread's people are
// replaced, and totals are rebuilt from the links.

const addresses = z
  .array(z.object({ name: z.string().nullable().optional(), email: z.string() }))
  .catch([]);
const companies = z.array(z.object({ email: z.string(), company: z.string().min(1) })).catch([]);

type Db = Pick<PrismaClient, "thread" | "googleAccount" | "contact" | "$transaction">;

export async function backfillContacts(db: Db, userId: string): Promise<{ threads: number }> {
  const account = await db.googleAccount.findUnique({ where: { userId }, select: { email: true } });
  if (!account) return { threads: 0 };
  const threads = await db.thread.findMany({
    where: { userId },
    select: {
      id: true,
      note: { select: { output: true } },
      messages: {
        select: {
          sentAt: true,
          fromName: true,
          fromEmail: true,
          toAddresses: true,
          ccAddresses: true,
          isFromUser: true,
        },
      },
    },
  });
  for (const thread of threads) {
    const people = threadPeople(
      thread.messages.map((m) => ({
        sentAt: m.sentAt,
        from: { name: m.fromName, email: m.fromEmail.toLowerCase() },
        to: addresses.parse(m.toAddresses).map((a) => ({ name: a.name ?? null, email: a.email })),
        cc: addresses.parse(m.ccAddresses).map((a) => ({ name: a.name ?? null, email: a.email })),
        isFromUser: m.isFromUser,
      })),
      account.email,
    );
    await db.$transaction((tx) => saveThreadContacts(tx, userId, thread.id, people));
  }
  // After every thread, so the contacts exist.
  for (const thread of threads) {
    const output = thread.note?.output as { companies?: unknown } | null | undefined;
    const named = companies.parse(output?.companies);
    if (named.length) await applyLlmCompanies(db, userId, named);
  }
  return { threads: threads.length };
}
