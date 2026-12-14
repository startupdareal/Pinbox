// The demo's admin area (/demo/admin): the staff screens on made-up accounts and numbers.
// Every account is invented (example.com addresses), built from a fixed seed so a visit
// always shows the same people, with dates relative to the visit. The numbers on
// Indicadores come from these same accounts where they can (actives, sign-ups, grants), so
// the two pages agree. Like the real page, groups under 10 people stay hidden.

import type { UserActions } from "@/components/admin/users/UserDrawer";
import type { LlmProvider, RejectReason } from "@/generated/prisma/enums";
import { COHORT_ROWS, COHORT_WEEKS } from "@/lib/admin-cohorts";
import {
  INACTIVE_DAYS,
  USER_FILTERS,
  USERS_PAGE_SIZE,
  emailMatches,
  type UserFilter,
  type UsersQuery,
} from "@/lib/admin-users";
import type { FunnelBar, FunnelStep } from "@/server/admin/acquisition";
import type { AdminMetrics } from "@/server/admin/metrics";
import { MIN_GROUP, minGroup } from "@/server/admin/min-group";
import type { CohortRow } from "@/server/admin/retention";
import { addDays, adminDay, weekStartDay, type AdminPeriod } from "@/server/admin/time";
import type { GmailState, UserDetails, UserRow, UsersPage } from "@/server/admin/users";
import { FEATURE_KEY, featuresWithOff, offFeatures, type FeatureName } from "@/lib/features";
import { DEMO_VISITOR_ID, getState, inFreeDemo, updateState } from "./store";
import { DEMO_EMAIL, DEMO_TIME_ZONE } from "./world";

/** The staff member "signed in" to the demo's admin area. Also one of the accounts. */
export const DEMO_STAFF_NAME = "Ana Ribeiro";
/** GOOGLE_USER_CAP in the demo: the meter shows grants out of 100. */
export const DEMO_USER_CAP = 100;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** A small seeded generator (mulberry32): the same accounts on every visit. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const NAMES = [
  "Ana Ribeiro",
  "Bruno Carvalho",
  "Camila Duarte",
  "Diego Moreira",
  "Eduarda Lima",
  "Felipe Araújo",
  "Gabriela Nunes",
  "Henrique Castro",
  "Isabela Rocha",
  "João Pedro Alves",
  "Karina Monteiro",
  "Lucas Barros",
  "Mariana Teixeira",
  "Nicolas Freitas",
  "Olívia Mendes",
  "Paulo Henrique Dias",
  "Quésia Farias",
  "Rafael Pinto",
  "Sofia Cardoso",
  "Thiago Correia",
  "Úrsula Batista",
  "Vinícius Gomes",
  "Yasmin Rezende",
  "Arthur Vieira",
  "Beatriz Campos",
  "Caio Fernandes",
  "Daniela Prado",
  "Enzo Martins",
  "Fernanda Lopes",
  "Gustavo Ramos",
  "Helena Souza",
  "Igor Machado",
  "Júlia Cavalcanti",
  "Leonardo Peixoto",
  "Manuela Azevedo",
  "Natália Brandão",
  "Otávio Siqueira",
  "Priscila Antunes",
  "Renato Coelho",
  "Sabrina Tavares",
  "Tiago Bezerra",
  "Valentina Rios",
  "William Santana",
  "Alice Moura",
  "Bernardo Lacerda",
  "Clara Fontes",
  "Davi Pacheco",
  "Elisa Guimarães",
  "Fábio Xavier",
  "Giovana Sales",
  "Heitor Amaral",
  "Larissa Queiroz",
  "Matheus Viana",
  "Nathalia Cunha",
  "Pietro Assis",
  "Rebeca Falcão",
  "Samuel Rangel",
  "Tânia Godoy",
] as const;

/** Accounts that never set a name: the table shows the email. */
const NAMELESS = ["contato.loja", "financeiro.clinica", "ola", "agenda.estudio", "time.vendas"];

const DOMAINS = ["example.com", "example.org", "example.net"];

const PROVIDERS: { provider: LlmProvider; model: string; weight: number }[] = [
  { provider: "ANTHROPIC", model: "claude-sonnet-5-5", weight: 0.5 },
  { provider: "OPENAI", model: "gpt-5-mini", weight: 0.25 },
  { provider: "GEMINI", model: "gemini-2.5-flash", weight: 0.12 },
  { provider: "OLLAMA", model: "llama3.1", weight: 0.08 },
  { provider: "OPENAI_COMPATIBLE", model: "mistral-small", weight: 0.05 },
];

function slug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, ".");
}

function uuid(random: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/** Made-up accounts with a feature off, as in the design's table (D241). */
const DEFAULT_OFF: Record<string, FeatureName[]> = {
  "Rafael Pinto": ["FOLLOW_UP_NUDGE"],
  "Camila Duarte": ["BOARD_SUGGESTIONS"],
};

/** Every demo account, newest first, as the drawer shows it. */
export function buildDemoAccounts(now: Date): UserDetails[] {
  const random = seeded(20261216);
  const people: { name: string | null; local: string }[] = [
    ...NAMES.map((name) => ({ name, local: slug(name) })),
    ...NAMELESS.map((local) => ({ name: null, local })),
  ];
  const accounts = people.map(({ name, local }, i): UserDetails => {
    const staff = name === DEMO_STAFF_NAME;
    const createdDaysAgo = staff ? 140 : Math.floor(random() * 120);
    const createdAt = new Date(now.getTime() - createdDaysAgo * DAY_MS - random() * 20 * HOUR_MS);

    const roll = random();
    // Sign-in is with Google, so every account has one: "NONE" never shows.
    const gmail: GmailState = staff
      ? "CONNECTED"
      : createdDaysAgo === 0 && roll < 0.6
        ? "SYNCING"
        : roll < 0.84
          ? "CONNECTED"
          : roll < 0.91
            ? "NEEDS_RECONNECT"
            : "DISCONNECTED";

    let pick = random();
    const choice = PROVIDERS.find((p) => (pick -= p.weight) < 0) ?? PROVIDERS[PROVIDERS.length - 1];
    const aiRoll = random();
    const aiState = staff ? "WORKING" : aiRoll < 0.1 ? "NONE" : aiRoll < 0.17 ? "ERROR" : "WORKING";

    // About half came by in the last day or so; a third not in the last 4 days.
    const seenRoll = random();
    const seenHoursAgo = staff
      ? 0.2
      : seenRoll < 0.45
        ? random() * 30
        : seenRoll < 0.65
          ? 30 + random() * 66
          : seenRoll < 0.8
            ? 96 + random() * 72
            : 168 + random() * 430;
    const lastSeenAt = new Date(
      Math.max(createdAt.getTime(), now.getTime() - seenHoursAgo * HOUR_MS),
    );
    const active = gmail === "CONNECTED" || gmail === "SYNCING";
    const ageDays = Math.min(30, Math.max(1, createdDaysAgo));
    const notes =
      active && aiState === "WORKING" ? Math.round(ageDays * (0.6 + random() * 2.4)) : 0;
    const activeDays = lastSeenAt
      ? Math.min(ageDays, Math.round(ageDays * (0.3 + random() * 0.6)))
      : 0;

    return {
      id: uuid(random),
      name,
      email: `${local}@${DOMAINS[i % DOMAINS.length]}`,
      createdAt,
      timeZone: i % 9 === 4 ? "Europe/Lisbon" : "America/Sao_Paulo",
      gmail: {
        state: gmail,
        // Minutes ago while connected; days ago once the connection stopped.
        lastSyncedAt: new Date(
          now.getTime() -
            (gmail === "CONNECTED" || gmail === "SYNCING"
              ? (2 + random() * 40) * 60_000
              : (6 + random() * 9) * DAY_MS),
        ),
        error:
          gmail === "NEEDS_RECONNECT"
            ? { code: "needs_reconnect", at: new Date(now.getTime() - (1 + random() * 5) * DAY_MS) }
            : gmail === "CONNECTED" && random() < 0.08
              ? { code: "gmail_rate_limited", at: new Date(now.getTime() - random() * 3 * DAY_MS) }
              : null,
      },
      ai: {
        provider: aiState === "NONE" ? null : choice.provider,
        state: aiState,
        model: aiState === "NONE" ? null : choice.model,
        error:
          aiState === "ERROR"
            ? {
                code: choice.provider === "OLLAMA" ? "llm_unreachable" : "llm_auth",
                at: new Date(now.getTime() - random() * 2 * DAY_MS),
              }
            : null,
      },
      usage: {
        notes,
        rejected: Math.round(notes * random() * 0.08),
        awaiting: Math.round(notes * random() * 0.15),
        savedMinutes: Math.round(notes * (2 + random() * 3)),
        activeDays,
        lastSeenAt,
      },
      isStaff: staff,
      features: featuresWithOff((name && DEFAULT_OFF[name]) || []),
    };
  });
  return accounts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * /demo-free's own account, "Você" (the demo mailbox's owner), newest of all so it opens
 * the list: its switches lock and unlock the app the visitor just saw (PRD 0010).
 */
export function visitorAccount(now: Date): UserDetails {
  return {
    id: DEMO_VISITOR_ID,
    name: "Você",
    email: DEMO_EMAIL,
    createdAt: new Date(now.getTime() - 10 * 60_000),
    timeZone: DEMO_TIME_ZONE,
    gmail: { state: "CONNECTED", lastSyncedAt: new Date(now.getTime() - 3 * 60_000), error: null },
    ai: { provider: "OLLAMA", state: "WORKING", model: "llama3.1", error: null },
    usage: {
      notes: 24,
      rejected: 1,
      awaiting: 4,
      savedMinutes: 96,
      activeDays: 1,
      lastSeenAt: now,
    },
    isStaff: false,
    features: featuresWithOff([]),
  };
}

let built: { at: Date; free: boolean; accounts: UserDetails[] } | null = null;

/** The accounts of this page load (dates relative to it), minus the ones the visitor deleted. */
export function demoAccounts(
  deleted: readonly string[] = getState().deletedAccounts,
  switched: Readonly<Record<string, FeatureName[]>> = getState().accountFeatures,
): UserDetails[] {
  const free = inFreeDemo();
  if (built?.free !== free) {
    const at = new Date();
    built = {
      at,
      free,
      accounts: [...(free ? [visitorAccount(at)] : []), ...buildDemoAccounts(at)],
    };
  }
  const gone = new Set(deleted);
  return built.accounts
    .filter((account) => !gone.has(account.id))
    .map((account) =>
      switched[account.id]
        ? { ...account, features: featuresWithOff(switched[account.id]) }
        : account,
    );
}

export function toRow(account: UserDetails): UserRow {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    createdAt: account.createdAt,
    lastSeenAt: account.usage.lastSeenAt,
    gmail: account.gmail.state,
    ai: { provider: account.ai.provider, state: account.ai.state },
    notes: account.usage.notes,
    off: offFeatures(account.features),
  };
}

/** The same filters as the real page (server/admin/users.ts filterWhere). */
function inFilter(account: UserDetails, filter: UserFilter, now: Date): boolean {
  switch (filter) {
    case "gmail":
      return !["CONNECTED", "SYNCING"].includes(account.gmail.state);
    case "ia":
      return account.ai.state !== "WORKING";
    case "inativos": {
      const since = addDays(adminDay(now), -(INACTIVE_DAYS - 1));
      const seen = account.usage.lastSeenAt;
      return !seen || adminDay(seen) < since;
    }
    default:
      return true;
  }
}

/** Name or email containing the text, or an ID starting with it; case ignored. */
function matchesSearch(account: UserDetails, q: string): boolean {
  if (!q) return true;
  const text = q.toLowerCase();
  const hex = text.replace(/-/g, "");
  return (
    (account.name ?? "").toLowerCase().includes(text) ||
    account.email.toLowerCase().includes(text) ||
    (/^[0-9a-f]+$/.test(hex) && account.id.replace(/-/g, "").startsWith(hex))
  );
}

/** Usuários' list on the demo accounts: what searchUsers returns for the real ones. */
export function demoUsersPage(accounts: UserDetails[], query: UsersQuery, now: Date): UsersPage {
  const found = accounts.filter(
    (account) => inFilter(account, query.filter, now) && matchesSearch(account, query.q),
  );
  const pages = Math.max(1, Math.ceil(found.length / USERS_PAGE_SIZE));
  const page = Math.min(query.page, pages);
  return {
    rows: found.slice((page - 1) * USERS_PAGE_SIZE, page * USERS_PAGE_SIZE).map(toRow),
    matches: found.length,
    counts: Object.fromEntries(
      USER_FILTERS.map((filter) => [
        filter,
        accounts.filter((a) => inFilter(a, filter, now)).length,
      ]),
    ) as Record<UserFilter, number>,
    page,
    pages,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The drawer's calls in the demo: nothing leaves the browser, and nothing is logged. */
export const demoUserActions: UserActions = {
  async openUser(userId) {
    await wait(150);
    const account = demoAccounts().find((a) => a.id === userId);
    return account ? { details: account, openedAt: new Date() } : null;
  },
  async resyncUser(userId) {
    await wait(400);
    const account = demoAccounts().find((a) => a.id === userId);
    if (!account) return "failed";
    return ["CONNECTED", "SYNCING"].includes(account.gmail.state) ? "requested" : "not_connected";
  },
  async deleteUser(userId, typedEmail) {
    await wait(400);
    const account = demoAccounts().find((a) => a.id === userId);
    if (!account) return "failed";
    if (account.isStaff) return "not_allowed";
    if (!emailMatches(typedEmail, account.email)) return "wrong_email";
    updateState((s) => ({ ...s, deletedAccounts: [...s.deletedAccounts, userId] }));
    return "deleted";
  },
  /** The demo's visitor is an ADMIN (canDelete); the switch changes only these accounts. */
  async setUserFeature(userId, feature, enabled) {
    await wait(250);
    const account = demoAccounts().find((a) => a.id === userId);
    if (!account) return "failed";
    const off = offFeatures({ ...account.features, [FEATURE_KEY[feature]]: enabled });
    updateState((s) => ({ ...s, accountFeatures: { ...s.accountFeatures, [userId]: off } }));
    return "saved";
  },
};

const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/**
 * Indicadores on the demo accounts. Counts that come from the accounts (actives, sign-ups,
 * grants, reconnections) are counted; the rest (visits, rejections, queue, tokens…) are
 * invented, scaled to the period.
 */
export function demoMetrics(accounts: UserDetails[], period: AdminPeriod, now: Date): AdminMetrics {
  const days = period;
  const scale = days / 30;
  const since = now.getTime() - days * DAY_MS;
  const weekAgo = now.getTime() - 7 * DAY_MS;

  const connected = accounts.filter((a) => ["CONNECTED", "SYNCING"].includes(a.gmail.state));
  const activeThisWeek = connected.filter(
    (a) => a.usage.lastSeenAt && a.usage.lastSeenAt.getTime() >= weekAgo,
  ).length;
  const northStar = Math.round(activeThisWeek * 0.62);
  const growth = [0.24, 0.3, 0.33, 0.4, 0.45, 0.52, 0.58, 0.66, 0.74, 0.83, 0.91];

  // "Quadros sugeridos pela IA": about two thirds of the connected accounts saw suggestions.
  const suggestionUsers = Math.round(connected.length * (days >= 30 ? 0.66 : 0.4));
  const sugShown = 28 * days + 12;
  const sugAccepted = Math.round(sugShown * 0.35);
  const sugDismissed = Math.round(sugShown * 0.46);

  // The funnel: sign-ups are the accounts created in the period.
  const signups = accounts.filter((a) => a.createdAt.getTime() >= since).length;
  const clicked = Math.round(signups * 2.4) + 2;
  const visits = clicked * 13 + Math.round(37 * scale);
  const aiConnected = Math.round(signups * 0.58);
  const firstBoard = Math.round(aiConnected * 0.86);
  const counts: Record<FunnelStep, number> = {
    clicked,
    granted: signups,
    aiConnected,
    firstBoard,
  };
  const steps: FunnelStep[] = ["clicked", "granted", "aiConnected", "firstBoard"];
  const bars: FunnelBar[] = steps.map((step, i) => ({
    step,
    count: counts[step],
    rate: share(counts[step], i === 0 ? visits : counts[steps[i - 1]]),
  }));
  const biggestDrop = bars.reduce<FunnelBar | null>(
    (worst, bar) => (bar.rate !== null && (!worst || bar.rate < (worst.rate ?? 1)) ? bar : worst),
    null,
  )?.step;
  const activated = Math.round(firstBoard * 0.62);

  // Cohorts: the last 8 signup weeks; under 10 people, the row is hidden.
  const thisWeek = weekStartDay(adminDay(now));
  const cohortSizes = [16, 12, 19, 9, 14, 21, 11, 7];
  const curve = [0.84, 0.69, 0.58, 0.47];
  const cohorts: CohortRow[] = Array.from({ length: COHORT_ROWS }, (_, i) => {
    const age = COHORT_ROWS - 1 - i;
    const people = cohortSizes[i];
    return {
      week: addDays(thisWeek, -7 * age),
      cohort: minGroup(people, {
        people,
        cells: COHORT_WEEKS.map((n, j) =>
          n > age
            ? { future: true as const }
            : { future: false as const, share: Math.min(1, curve[j] + ((i * 7) % 5) / 50 - 0.04) },
        ),
      }),
    };
  });

  // Quality: per provider, 10+ users or pooled into "Outros".
  const byProvider = new Map<LlmProvider, number>();
  for (const a of accounts)
    if (a.ai.provider) byProvider.set(a.ai.provider, (byProvider.get(a.ai.provider) ?? 0) + 1);
  const big = [...byProvider].filter(([, n]) => n >= MIN_GROUP).sort((a, b) => b[1] - a[1]);
  const others = [...byProvider].filter(([, n]) => n < MIN_GROUP).reduce((t, [, n]) => t + n, 0);
  const created = Math.round(820 * scale);
  const rejected = Math.round(created * 0.052);
  const analyses = Math.round(created * 1.42);
  const failed = Math.round(analyses * 0.009);
  const wrong = Math.round(rejected * 0.46);
  const bad = Math.round(rejected * 0.33);
  const reasons: { reason: RejectReason; count: number }[] = [
    { reason: "WRONG_CATEGORY", count: wrong },
    { reason: "BAD_SUMMARY", count: bad },
    { reason: "OUT_OF_PERIOD", count: rejected - wrong - bad },
  ];

  // "Ativos na semana 4": the visible cohorts old enough to have that week.
  const week4 = cohorts.flatMap(({ cohort }) => {
    const cell = cohort.hidden ? null : cohort.value.cells[COHORT_WEEKS.indexOf(4)];
    return cell && !cell.future ? [cell.share] : [];
  });

  const started = Math.round(64 * scale);
  const answered = Math.round(started * 0.71);

  return {
    computedAt: new Date(now.getTime() - 3 * 60_000).toISOString(),
    period,
    northStar: {
      thisWeek: northStar,
      lastWeek: Math.round(northStar * growth[10]),
      change: northStar - Math.round(northStar * growth[10]),
      shareOfActives: share(northStar, activeThisWeek),
      weeks: [...growth.map((g) => Math.round(northStar * g)), northStar],
    },
    actives: {
      thisWeek: activeThisWeek,
      change: Math.round(activeThisWeek * 0.12),
      connected: connected.length,
    },
    acquisition: {
      visits,
      bars,
      biggestDrop: biggestDrop ?? null,
      signups,
      minutesToFirstBoard: 11,
      refusals: Math.max(0, clicked - signups - 3),
      activation: { eligible: firstBoard, activated, rate: share(activated, firstBoard) },
    },
    retention: {
      cohorts,
      week4: week4.length ? week4.reduce((t, x) => t + x, 0) / week4.length : null,
      disconnected: accounts.filter((a) => a.gmail.state === "DISCONNECTED").length,
      deleted: getState().deletedAccounts.length + 1,
      needsReconnect: accounts.filter((a) => a.gmail.state === "NEEDS_RECONNECT").length,
    },
    quality: {
      hitRate: share(created - rejected, created),
      created,
      rejected,
      rescuedPerThousand: 1.6,
      analyses,
      failed,
      failedRate: share(failed, analyses),
      reasons: reasons.map((r) => ({ ...r, share: share(r.count, rejected) })),
      providers: [
        ...big.map(([provider, users], i) => ({
          provider,
          row: minGroup(users, {
            users,
            failedRate: 0.004 + i * 0.006,
            hitRate: 0.957 - i * 0.021,
          }),
        })),
        {
          provider: "OTHERS" as const,
          row: minGroup(others, { users: others, failedRate: 0.021, hitRate: 0.91 }),
        },
      ],
    },
    // The design's sample numbers, scaled to the period (PRD 0008 req. 33–36). The 3rd
    // position falls under 10 people in 7 dias, so the demo shows a hidden bar.
    suggestions: {
      tiles: minGroup(suggestionUsers, {
        shown: sugShown,
        accepted: sugAccepted,
        dismissed: sugDismissed,
        unanswered: sugShown - sugAccepted - sugDismissed,
        answered: sugAccepted + sugDismissed,
        acceptanceRate: share(sugAccepted, sugAccepted + sugDismissed),
        dismissedShare: share(sugDismissed, sugAccepted + sugDismissed),
        usersShown: suggestionUsers,
        usersAccepted: Math.round(suggestionUsers * 0.6),
        acceptedOld: days >= 30 ? Math.round(sugAccepted * 0.4) : 0,
        inUseShare: days >= 30 ? 0.76 : null,
      }),
      positions: ([1, 2, 3] as const).map((position, i) => {
        const accepted = Math.round(sugAccepted * [0.47, 0.33, 0.2][i]);
        const dismissed = Math.round(sugDismissed * [0.3, 0.33, 0.37][i]);
        return {
          position,
          bar: minGroup(Math.round(suggestionUsers * [0.9, 0.7, 0.45][i]), {
            accepted,
            dismissed,
            rate: share(accepted, accepted + dismissed) ?? 0,
          }),
        };
      }),
    },
    value: {
      minutesPerUserWeek: 148,
      answeredRate: share(answered, started),
      started,
      answered,
      meanAnswerDays: 2.3,
    },
    operations: {
      grants: accounts.filter((a) => a.gmail.state !== "DISCONNECTED").length,
      syncDelay: { medianMinutes: 1.6, p95Minutes: 5.8 },
      queued: 4,
      failedJobs: 1,
      gmailErrorRate: 0.002,
      gmailQuotaUsed: 0.03,
      tokensPerActiveUser: 38_500,
      analysisMedianMs: 2_900,
    },
  };
}
