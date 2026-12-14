import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { USERS_PAGE_SIZE } from "@/lib/admin-users";
import { routes } from "@/lib/routes";
import { MIN_GROUP } from "@/server/admin/min-group";
import {
  DEMO_STAFF_NAME,
  buildDemoAccounts,
  demoAccounts,
  demoMetrics,
  demoUserActions,
  demoUsersPage,
} from "./admin";
import { getState, resetForTests } from "./store";

const NOW = new Date("2026-12-16T15:00:00Z"); // 12:00 in São Paulo
const DAY_MS = 86_400_000;
const accounts = buildDemoAccounts(NOW);
const page = (q = "", filter: "todos" | "gmail" | "ia" | "inativos" = "todos", n = 1) =>
  demoUsersPage(accounts, { q, filter, page: n }, NOW);

beforeEach(() => resetForTests(NOW));
afterEach(() => resetForTests());

describe("demo admin accounts", () => {
  it("are the same on every visit, newest first, with made-up addresses only", () => {
    expect(buildDemoAccounts(NOW)).toEqual(accounts);
    expect(accounts.length).toBeGreaterThan(USERS_PAGE_SIZE * 2);
    expect(new Set(accounts.map((a) => a.id)).size).toBe(accounts.length);
    for (const a of accounts) {
      expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a.email).toMatch(/@example\.(com|org|net)$/);
      // Sign-in is with Google: every account has one.
      expect(a.gmail.state).not.toBe("NONE");
      expect(a.createdAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
    const times = accounts.map((a) => a.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("include the signed-in staff member, who can't be deleted", () => {
    const staff = accounts.filter((a) => a.isStaff);
    expect(staff).toHaveLength(1);
    expect(staff[0].name).toBe(DEMO_STAFF_NAME);
  });

  it("page, filter and search like the real list", () => {
    const all = page();
    expect(all.rows).toHaveLength(USERS_PAGE_SIZE);
    expect(all.matches).toBe(accounts.length);
    expect(all.pages).toBe(Math.ceil(accounts.length / USERS_PAGE_SIZE));
    expect(page("", "todos", 99).page).toBe(all.pages);

    expect(page("", "gmail").rows.every((r) => !["CONNECTED", "SYNCING"].includes(r.gmail))).toBe(
      true,
    );
    expect(page("", "ia").rows.every((r) => r.ai.state !== "WORKING")).toBe(true);
    const fourDays = NOW.getTime() - 3 * DAY_MS - 15 * 3_600_000; // before today-3 in São Paulo
    expect(page("", "inativos").rows.every((r) => r.lastSeenAt!.getTime() < fourDays)).toBe(true);
    for (const filter of ["gmail", "ia", "inativos"] as const) {
      expect(all.counts[filter]).toBe(page("", filter).matches);
      expect(all.counts[filter]).toBeGreaterThan(0);
    }

    const someone = accounts[7];
    expect(page(someone.name!.split(" ")[0].toUpperCase()).rows.map((r) => r.id)).toContain(
      someone.id,
    );
    expect(page(someone.email).rows.map((r) => r.id)).toEqual([someone.id]);
    expect(page(someone.id.slice(0, 8)).rows.map((r) => r.id)).toContain(someone.id);
    expect(page("ninguém-com-esse-nome").rows).toEqual([]);
  });
});

describe("demo admin actions", () => {
  it("open an account, request a sync only while Gmail is connected", async () => {
    const [connected] = demoAccounts().filter((a) => a.gmail.state === "CONNECTED");
    const [stopped] = demoAccounts().filter((a) => a.gmail.state === "DISCONNECTED");
    expect((await demoUserActions.openUser(connected.id))?.details.email).toBe(connected.email);
    expect(await demoUserActions.openUser("00000000-0000-4000-a000-000000000000")).toBeNull();
    expect(await demoUserActions.resyncUser(connected.id)).toBe("requested");
    expect(await demoUserActions.resyncUser(stopped.id)).toBe("not_connected");
  });

  it("delete an account only with its email typed, never the staff member's", async () => {
    const target = demoAccounts().find((a) => !a.isStaff)!;
    const staff = demoAccounts().find((a) => a.isStaff)!;
    expect(await demoUserActions.deleteUser(staff.id, staff.email)).toBe("not_allowed");
    expect(await demoUserActions.deleteUser(target.id, "outra@example.com")).toBe("wrong_email");
    expect(await demoUserActions.deleteUser(target.id, ` ${target.email.toUpperCase()} `)).toBe(
      "deleted",
    );
    expect(getState().deletedAccounts).toEqual([target.id]);
    expect(demoAccounts().map((a) => a.id)).not.toContain(target.id);
    expect(await demoUserActions.openUser(target.id)).toBeNull();
  });
});

describe("demo admin numbers", () => {
  it("count sign-ups, actives and grants from the same accounts", () => {
    for (const period of [7, 30, 90] as const) {
      const m = demoMetrics(accounts, period, NOW);
      expect(m.period).toBe(period);
      expect(m.acquisition.signups).toBe(
        accounts.filter((a) => a.createdAt.getTime() >= NOW.getTime() - period * DAY_MS).length,
      );
      expect(m.acquisition.bars.map((b) => b.count)).toEqual(
        [...m.acquisition.bars.map((b) => b.count)].sort((a, b) => b - a),
      );
      expect(m.acquisition.biggestDrop).not.toBeNull();
    }
    const m = demoMetrics(accounts, 30, NOW);
    expect(m.actives.connected).toBe(
      accounts.filter((a) => ["CONNECTED", "SYNCING"].includes(a.gmail.state)).length,
    );
    expect(m.actives.thisWeek).toBeLessThanOrEqual(m.actives.connected);
    expect(m.northStar.thisWeek).toBeLessThanOrEqual(m.actives.thisWeek);
    expect(m.northStar.weeks).toHaveLength(12);
    expect(m.northStar.weeks.at(-1)).toBe(m.northStar.thisWeek);
    expect(m.operations.grants).toBeLessThanOrEqual(accounts.length);
    expect(m.quality.reasons.reduce((t, r) => t + r.count, 0)).toBe(m.quality.rejected);
  });

  it("suggestions: groups that add up, '—' under 14 days, a hidden 3rd bar in 7 dias", () => {
    for (const period of [7, 30, 90] as const) {
      const { tiles, positions } = demoMetrics(accounts, period, NOW).suggestions;
      if (tiles.hidden) throw new Error(`tiles hidden for ${period}`);
      const t = tiles.value;
      expect(t.usersShown).toBeGreaterThanOrEqual(MIN_GROUP);
      expect(t.accepted + t.dismissed + t.unanswered).toBe(t.shown);
      expect(t.usersAccepted).toBeLessThanOrEqual(t.usersShown);
      expect(t.inUseShare === null).toBe(period === 7);
      expect(positions.map((p) => p.position)).toEqual([1, 2, 3]);
      for (const { bar } of positions)
        if (!bar.hidden) expect(bar.value.accepted + bar.value.dismissed).toBeGreaterThan(0);
    }
    const week = demoMetrics(accounts, 7, NOW).suggestions.positions;
    expect(week.map((p) => p.bar.hidden)).toEqual([false, false, true]);
  });

  it("hide every group under 10 people, as the real page does", () => {
    const m = demoMetrics(accounts, 30, NOW);
    expect(m.retention.cohorts).toHaveLength(8);
    for (const { cohort } of m.retention.cohorts)
      if (!cohort.hidden) expect(cohort.value.people).toBeGreaterThanOrEqual(MIN_GROUP);
    expect(m.retention.cohorts.some(({ cohort }) => cohort.hidden)).toBe(true);
    for (const { row } of m.quality.providers)
      if (!row.hidden) expect(row.value.users).toBeGreaterThanOrEqual(MIN_GROUP);
    // A cohort N weeks old has the columns up to week N: the oldest (7 weeks) has 1, 2 and 4.
    const visible = m.retention.cohorts.flatMap(({ cohort }, i) =>
      cohort.hidden ? [] : [{ age: 7 - i, cells: cohort.value.cells }],
    );
    expect(visible.length).toBeGreaterThan(3);
    for (const { age, cells } of visible)
      expect(cells.map((c) => c.future)).toEqual([1, 2, 4, 8].map((n) => n > age));
  });
});

describe("admin routes", () => {
  it("stay /admin outside the demo", () => {
    expect(routes.admin).toBe("/admin");
    expect(routes.adminUsers).toBe("/admin/usuarios");
  });
});
