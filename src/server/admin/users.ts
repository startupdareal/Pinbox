// Usuários (PRD 0006 req. 25–29; D151–D155): account and connection facts for support.
// Every select lists its columns: nothing that comes from a user's Gmail is read here
// (titles, summaries, senders, contacts, subjects, follow-up text, prompts).

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { LlmProvider } from "@/generated/prisma/enums";
import {
  INACTIVE_DAYS,
  USER_FILTERS,
  USERS_PAGE_SIZE,
  idPrefixRange,
  type UserFilter,
  type UsersQuery,
} from "@/lib/admin-users";
import { featuresWithOff, offFeatures, type FeatureName, type Features } from "@/lib/features";
import { summarizeLedger } from "@/lib/time-saved";
import type { GmailErrorKind } from "../gmail/client";
import { ledgerGroups } from "../queries/stats";
import { addDays, adminDay, dayAsDate } from "./time";

type Db = Pick<
  PrismaClient,
  "user" | "note" | "feedbackEvent" | "followUp" | "userActivityDay" | "$queryRaw"
>;

const DAY_MS = 86_400_000;
/** The drawer's and the table's "últimos 30 dias". */
export const USAGE_DAYS = 30;

/** D154. NONE: no Google account at all (shouldn't happen: sign-in is with Google). */
export type GmailState = "CONNECTED" | "SYNCING" | "NEEDS_RECONNECT" | "DISCONNECTED" | "NONE";
export type AiState = "WORKING" | "ERROR" | "NONE";

export type UserRow = {
  id: string;
  name: string | null;
  email: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  gmail: GmailState;
  ai: { provider: LlmProvider | null; state: AiState };
  /** Post-its created in the last 30 days. */
  notes: number;
  /** Features turned off (PRD 0010 req. 7): the padlock next to the name. */
  off: FeatureName[];
};

export type UsersPage = {
  rows: UserRow[];
  /** Accounts matching the filter and the search: the M of "Mostrando N de M". */
  matches: number;
  /** Every account per filter, without the search (the filter buttons). */
  counts: Record<UserFilter, number>;
  page: number;
  pages: number;
};

type GmailFields = {
  status: "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED";
  syncState: "IDLE" | "FIRST_SYNC" | "SYNCING" | "ERROR";
} | null;

export function gmailState(account: GmailFields): GmailState {
  if (!account) return "NONE";
  if (account.status === "NEEDS_RECONNECT") return "NEEDS_RECONNECT";
  if (account.status === "DISCONNECTED") return "DISCONNECTED";
  return account.syncState === "FIRST_SYNC" ? "SYNCING" : "CONNECTED";
}

type AiFields = { provider: LlmProvider; status: "NOT_CONFIGURED" | "CONNECTED" | "ERROR" } | null;

export function aiState(connection: AiFields): UserRow["ai"] {
  if (!connection || connection.status === "NOT_CONFIGURED")
    return { provider: null, state: "NONE" };
  return {
    provider: connection.provider,
    state: connection.status === "CONNECTED" ? "WORKING" : "ERROR",
  };
}

function filterWhere(filter: UserFilter, now: Date): Prisma.UserWhereInput {
  switch (filter) {
    case "gmail":
      return { OR: [{ googleAccount: null }, { googleAccount: { status: { not: "ACTIVE" } } }] };
    case "ia":
      return { OR: [{ llmConnection: null }, { llmConnection: { status: { not: "CONNECTED" } } }] };
    case "inativos": {
      const since = dayAsDate(addDays(adminDay(now), -(INACTIVE_DAYS - 1)));
      return { activityDays: { none: { day: { gte: since } } } };
    }
    default:
      return {};
  }
}

/** Name or email containing the text, or an ID starting with it; case ignored (req. 26). */
export function searchWhere(q: string): Prisma.UserWhereInput {
  if (!q) return {};
  const range = idPrefixRange(q);
  return {
    OR: [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      ...(range ? [{ id: range }] : []),
    ],
  };
}

export async function searchUsers(db: Db, query: UsersQuery, now: Date): Promise<UsersPage> {
  const since = new Date(now.getTime() - USAGE_DAYS * DAY_MS);
  const where: Prisma.UserWhereInput = {
    AND: [filterWhere(query.filter, now), searchWhere(query.q)],
  };
  const [matches, ...counts] = await Promise.all([
    db.user.count({ where }),
    ...USER_FILTERS.map((filter) => db.user.count({ where: filterWhere(filter, now) })),
  ]);
  const pages = Math.max(1, Math.ceil(matches / USERS_PAGE_SIZE));
  const page = Math.min(query.page, pages);
  const found = await db.user.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * USERS_PAGE_SIZE,
    take: USERS_PAGE_SIZE,
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      lastSeenAt: true,
      googleAccount: { select: { status: true, syncState: true } },
      llmConnection: { select: { provider: true, status: true } },
      _count: { select: { notes: { where: { createdAt: { gte: since } } } } },
      features: { where: { enabled: false }, select: { feature: true } },
    },
  });
  return {
    rows: found.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt,
      gmail: gmailState(user.googleAccount),
      ai: aiState(user.llmConnection),
      notes: user._count.notes,
      off: offFeatures(featuresWithOff(user.features.map((row) => row.feature))),
    })),
    matches,
    counts: Object.fromEntries(USER_FILTERS.map((filter, i) => [filter, counts[i]])) as Record<
      UserFilter,
      number
    >,
    page,
    pages,
  };
}

// ─── The drawer (req. 28, D153) ─────────────────────────────────────────────

const GMAIL_KINDS = [
  "unauthorized",
  "forbidden",
  "not_found",
  "rate_limited",
  "unavailable",
  "bad_request",
  "invalid_response",
] as const satisfies readonly Lowercase<GmailErrorKind>[];

/** The codes `syncErrorCode` writes (gmail/first-sync.ts), without Google's reason. */
const SYNC_ERROR_CODES = new Set<string>([
  "needs_reconnect",
  "google_token_unavailable",
  "internal",
  ...GMAIL_KINDS.map((kind) => `gmail_${kind}`),
]);

/** A stored sync error as a known code; anything else is "unknown_error" (D153). */
export function gmailErrorCode(stored: string): string {
  const base = stored.split(":")[0];
  return SYNC_ERROR_CODES.has(base) ? base : "unknown_error";
}

export type ErrorCode = { code: string; at: Date | null };

export type UserDetails = {
  id: string;
  name: string | null;
  email: string;
  createdAt: Date;
  timeZone: string | null;
  gmail: { state: GmailState; lastSyncedAt: Date | null; error: ErrorCode | null };
  ai: UserRow["ai"] & { model: string | null; error: ErrorCode | null };
  usage: {
    notes: number;
    rejected: number;
    awaiting: number;
    /** Tempo de volta over the last 30 days, minutes. */
    savedMinutes: number;
    activeDays: number;
    lastSeenAt: Date | null;
  };
  /** Staff accounts can't be deleted here (D157). */
  isStaff: boolean;
  /** "Funcionalidades" (PRD 0010 req. 5). Not Gmail data: a setting staff made. */
  features: Features;
};

export async function userDetails(db: Db, userId: string, now: Date): Promise<UserDetails | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      lastSeenAt: true,
      settings: { select: { timeZone: true } },
      staffMember: { select: { role: true } },
      googleAccount: {
        select: {
          status: true,
          syncState: true,
          lastSyncedAt: true,
          lastSyncError: true,
          lastSyncErrorAt: true,
        },
      },
      llmConnection: {
        select: { provider: true, status: true, model: true, lastError: true, lastCheckedAt: true },
      },
      features: { where: { enabled: false }, select: { feature: true } },
    },
  });
  if (!user) return null;

  const since = new Date(now.getTime() - USAGE_DAYS * DAY_MS);
  const today = adminDay(now);
  const fromDay = addDays(today, -(USAGE_DAYS - 1));
  const mine = { userId };
  const [notes, rejected, awaiting, activeDays, groups] = await Promise.all([
    db.note.count({ where: { ...mine, createdAt: { gte: since } } }),
    db.feedbackEvent.count({ where: { ...mine, kind: "REJECTED", createdAt: { gte: since } } }),
    db.followUp.count({ where: { ...mine, sentAt: { gte: since } } }),
    db.userActivityDay.count({ where: { ...mine, day: { gte: dayAsDate(fromDay) } } }),
    ledgerGroups(db, userId, { from: fromDay, to: today }),
  ]);

  const account = user.googleAccount;
  const connection = user.llmConnection;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    timeZone: user.settings?.timeZone ?? null,
    gmail: {
      state: gmailState(account),
      lastSyncedAt: account?.lastSyncedAt ?? null,
      error: account?.lastSyncError
        ? { code: gmailErrorCode(account.lastSyncError), at: account.lastSyncErrorAt }
        : null,
    },
    ai: {
      ...aiState(connection),
      model: connection?.model ?? null,
      error: connection?.lastError
        ? { code: `llm_${connection.lastError.toLowerCase()}`, at: connection.lastCheckedAt }
        : null,
    },
    usage: {
      notes,
      rejected,
      awaiting,
      savedMinutes: summarizeLedger(groups, { from: fromDay, to: today, bucket: "day" }).total,
      activeDays,
      lastSeenAt: user.lastSeenAt,
    },
    isStaff: user.staffMember !== null,
    features: featuresWithOff(user.features.map((row) => row.feature)),
  };
}
