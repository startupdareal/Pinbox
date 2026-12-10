import type { Prisma, PrismaClient } from "@/generated/prisma/client";

// Contacts from the From, To and Cc headers of synced messages (PRD req. 36; task 8.1).
// Not the user (the connected address, or any address they sent from) and not obvious
// no-reply senders. Company from the email domain except free-mail (D16); a company the
// LLM names fills in for free-mail addresses (applyLlmCompanies).
//
// Each thread's people are stored as ThreadContact rows with their own figures (last
// seen, emails from the user). A contact's lastEmailAt and emailsFromUser are rebuilt
// from those rows, so saving a thread again, or removing it, never double-counts.

/** D16: these domains say nothing about a company. */
export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.com.br",
  "hotmail.com",
  "hotmail.com.br",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "zoho.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "ig.com.br",
  "globo.com",
  "r7.com",
]);

/** Second-level suffixes: the company label comes before these ("acme.com.br" → "acme"). */
const SECOND_LEVEL = new Set([
  "com",
  "org",
  "net",
  "gov",
  "edu",
  "co",
  "ac",
  "art",
  "adv",
  "eng",
  "ind",
  "inf",
  "med",
]);

/** PRD req. 36: "no-reply@", "noreply@", "notifications@" and the like. */
const NO_REPLY =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|nao[-_.]?responda|notifications?|notificacoes|notificacao|mailer[-_.]?daemon|postmaster|bounces?)([-_.+].*)?$|noreply/;

export function isNoReply(email: string): boolean {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return NO_REPLY.test(local);
}

/** D16: "dana@northwind.com" → "Northwind", "x@acme-corp.com.br" → "Acme Corp"; free mail → null. */
export function companyFromDomain(email: string): string | null {
  const domain = email.split("@")[1]?.toLowerCase().trim();
  if (!domain || FREE_MAIL_DOMAINS.has(domain)) return null;
  const labels = domain.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  // Drop the top-level domain, and a second-level one like "com" in "com.br".
  let end = labels.length - 1;
  if (end >= 2 && labels[end].length === 2 && SECOND_LEVEL.has(labels[end - 1])) end -= 1;
  const label = labels[end - 1];
  if (!label) return null;
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

type Address = { name: string | null; email: string };
export type ContactMessage = {
  sentAt: Date;
  from: Address;
  to: Address[];
  cc: Address[];
  isFromUser: boolean;
};

export type ThreadPerson = {
  email: string;
  name: string | null;
  lastSeenAt: Date;
  emailsFromUser: number;
};

/** The thread's people, with their figures. Pure, for testing. */
export function threadPeople(messages: ContactMessage[], userEmail: string): ThreadPerson[] {
  const self = new Set([userEmail.trim().toLowerCase()]);
  for (const m of messages) if (m.isFromUser && m.from.email) self.add(m.from.email);

  const people = new Map<string, ThreadPerson>();
  const see = (address: Address, at: Date, fromUser: boolean, isSender: boolean) => {
    const email = address.email.trim().toLowerCase();
    if (!email.includes("@") || self.has(email) || isNoReply(email)) return;
    const person = people.get(email) ?? {
      email,
      name: null,
      lastSeenAt: at,
      emailsFromUser: 0,
    };
    if (at > person.lastSeenAt) person.lastSeenAt = at;
    // The name from their own From header wins over how others address them.
    const name = address.name?.trim() || null;
    if (name && (isSender || !person.name)) person.name = name;
    if (fromUser) person.emailsFromUser += 1;
    people.set(email, person);
  };

  for (const m of [...messages].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())) {
    if (!m.isFromUser) see(m.from, m.sentAt, false, true);
    // A recipient counts once per message, even if listed in both To and Cc.
    const recipients = new Map([...m.to, ...m.cc].map((a) => [a.email.toLowerCase(), a]));
    for (const address of recipients.values()) see(address, m.sentAt, m.isFromUser, false);
  }
  return [...people.values()];
}

type Tx = Pick<Prisma.TransactionClient, "contact" | "threadContact">;

/**
 * Rebuilds the contacts' totals from their threads, and deletes contacts left with no
 * thread (D1 keeps no email-derived data that isn't needed).
 */
export async function refreshContacts(tx: Tx, contactIds: string[]): Promise<void> {
  if (contactIds.length === 0) return;
  const totals = await tx.threadContact.groupBy({
    by: ["contactId"],
    where: { contactId: { in: contactIds } },
    _max: { lastSeenAt: true },
    _sum: { emailsFromUser: true },
  });
  for (const total of totals) {
    await tx.contact.update({
      where: { id: total.contactId },
      data: {
        lastEmailAt: total._max.lastSeenAt ?? undefined,
        emailsFromUser: total._sum.emailsFromUser ?? 0,
      },
    });
  }
  const kept = new Set(totals.map((t) => t.contactId));
  const orphans = contactIds.filter((id) => !kept.has(id));
  if (orphans.length) await tx.contact.deleteMany({ where: { id: { in: orphans } } });
}

/** Replaces a thread's people with `people` and updates the contacts involved. */
export async function saveThreadContacts(
  tx: Tx,
  userId: string,
  threadId: string,
  people: ThreadPerson[],
): Promise<void> {
  const before = await tx.threadContact.findMany({
    where: { threadId },
    select: { contactId: true },
  });
  const ids: string[] = [];
  for (const person of people) {
    const company = companyFromDomain(person.email);
    const contact = await tx.contact.upsert({
      where: { userId_email: { userId, email: person.email } },
      create: {
        userId,
        email: person.email,
        name: person.name,
        company,
        companySource: company ? "DOMAIN" : null,
        lastEmailAt: person.lastSeenAt,
      },
      // A newer name replaces an older one; an empty one never erases it.
      update: person.name ? { name: person.name } : {},
      select: { id: true },
    });
    ids.push(contact.id);
    const figures = { lastSeenAt: person.lastSeenAt, emailsFromUser: person.emailsFromUser };
    await tx.threadContact.upsert({
      where: { threadId_contactId: { threadId, contactId: contact.id } },
      create: { threadId, contactId: contact.id, ...figures },
      update: figures,
    });
  }
  await tx.threadContact.deleteMany({ where: { threadId, contactId: { notIn: ids } } });
  await refreshContacts(tx, [...new Set([...ids, ...before.map((b) => b.contactId)])]);
}

/**
 * Companies the LLM named (`companies` in the analysis). D16: they fill in only where
 * the domain gave none (free mail), or replace an earlier LLM guess.
 */
export async function applyLlmCompanies(
  db: Pick<PrismaClient, "contact">,
  userId: string,
  companies: { email: string; company: string }[],
): Promise<void> {
  for (const { email, company } of companies) {
    await db.contact.updateMany({
      where: {
        userId,
        email: email.trim().toLowerCase(),
        OR: [{ companySource: null }, { companySource: "LLM" }],
      },
      data: { company: company.trim(), companySource: "LLM" },
    });
  }
}
