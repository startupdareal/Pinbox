// The Usuários actions' order of checks (PRD 0006 req. 28, 30, 31; D152, D156, D157).

import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];
const requireStaff = vi.fn();
const staffAccess = vi.fn(
  async (
    _staff: unknown,
    action: string,
    _target: unknown,
    load: () => unknown,
    detail?: string,
  ) => {
    order.push(detail ? `log:${action}:${detail}` : `log:${action}`);
    return load();
  },
);
const setFeature = vi.fn(async () => {
  order.push("upsert");
});
const userDetails = vi.fn(async () => {
  order.push("read");
  return { id: "x" };
});
const deleteAccount = vi.fn(async () => ({ ok: true }));
const requestResync = vi.fn(async () => ({ ok: true, job: "historySync" }));
const findUnique = vi.fn();

vi.mock("@/server/admin/staff", () => ({ requireStaff, staffAccess }));
vi.mock("@/server/admin/users", () => ({ userDetails }));
vi.mock("@/server/account/delete-account", () => ({ deleteAccount }));
vi.mock("@/server/admin/resync", () => ({ requestResync }));
vi.mock("@/server/account/features", () => ({ setFeature }));
vi.mock("@/server/db", () => ({ getDb: () => ({ user: { findUnique } }) }));
vi.mock("@/server/jobs/queue", () => ({ enqueue: vi.fn(), getBoss: vi.fn(async () => ({})) }));
vi.mock("@/server/crypto/encryption", () => ({ secrets: () => ({}) }));
vi.mock("@/server/funnel/server-events", () => ({ grantKey: () => Buffer.alloc(32) }));
vi.mock("@/env", () => ({ getEnv: () => ({}) }));
vi.mock("@/server/log", () => ({
  log: { error: vi.fn(), child: () => ({ info: vi.fn() }) },
}));

const { deleteUser, openUser, resyncUser, setUserFeature } = await import("./actions");

const ID = "01a26e07-7b92-7199-9afa-4378d2862d31";
const admin = {
  userId: "01a20000-0000-7000-8000-000000000001",
  memberId: "01a20000-0000-7000-8000-0000000000aa",
  name: "Ana",
  role: "ADMIN",
};

beforeEach(() => {
  order.length = 0;
  vi.clearAllMocks();
  requireStaff.mockResolvedValue(admin);
});

describe("openUser", () => {
  it("logs VIEW_USER before reading anything", async () => {
    expect(await openUser(ID)).toMatchObject({ details: { id: "x" } });
    expect(order).toEqual(["log:VIEW_USER", "read"]);
  });

  it("is a 404 for non-staff, before any log", async () => {
    requireStaff.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(openUser(ID)).rejects.toThrow("NOT_FOUND");
    expect(order).toEqual([]);
  });

  it("ignores something that isn't an ID", async () => {
    expect(await openUser("../etc")).toBeNull();
    expect(staffAccess).not.toHaveBeenCalled();
  });
});

describe("resyncUser", () => {
  it("logs RESYNC_USER and says when Gmail isn't connected (D156)", async () => {
    expect(await resyncUser(ID)).toBe("requested");
    requestResync.mockResolvedValueOnce({ ok: false, reason: "not_connected" } as never);
    expect(await resyncUser(ID)).toBe("not_connected");
    expect(order).toEqual(["log:RESYNC_USER", "log:RESYNC_USER"]);
  });
});

describe("deleteUser (D157)", () => {
  it("asks for ADMIN", async () => {
    findUnique.mockResolvedValue({ email: "x@exemplo.com", staffMember: null });
    await deleteUser(ID, "x@exemplo.com");
    expect(requireStaff).toHaveBeenCalledWith("ADMIN");
  });

  it("checks the email again, then logs DELETE_USER and deletes", async () => {
    findUnique.mockResolvedValue({ email: "Pessoa@Exemplo.com", staffMember: null });
    expect(await deleteUser(ID, "pessoa@exemplo.co")).toBe("wrong_email");
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(order).toEqual([]);

    expect(await deleteUser(ID, " pessoa@exemplo.com ")).toBe("deleted");
    expect(order).toEqual(["log:DELETE_USER"]);
    expect(deleteAccount).toHaveBeenCalledWith(expect.any(Object), ID);
  });

  it("refuses staff accounts and your own", async () => {
    findUnique.mockResolvedValue({ email: "e@exemplo.com", staffMember: { role: "SUPPORT" } });
    expect(await deleteUser(ID, "e@exemplo.com")).toBe("not_allowed");
    expect(await deleteUser(admin.userId, "e@exemplo.com")).toBe("not_allowed");
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});

describe("setUserFeature (PRD 0010 req. 6)", () => {
  it("logs SET_FEATURE with the detail, then upserts with the staff member's id", async () => {
    findUnique.mockResolvedValue({ id: ID });
    expect(await setUserFeature(ID, "FOLLOW_UP_NUDGE", false)).toBe("saved");
    expect(order).toEqual(["log:SET_FEATURE:FOLLOW_UP_NUDGE=off", "upsert"]);
    expect(setFeature).toHaveBeenCalledWith(expect.anything(), {
      userId: ID,
      feature: "FOLLOW_UP_NUDGE",
      enabled: false,
      staffMemberId: admin.memberId,
    });
    order.length = 0;
    expect(await setUserFeature(ID, "BOARD_SUGGESTIONS", true)).toBe("saved");
    expect(order).toEqual(["log:SET_FEATURE:BOARD_SUGGESTIONS=on", "upsert"]);
  });

  it("refuses SUPPORT staff, with no log row and no change (D234)", async () => {
    requireStaff.mockResolvedValue({ ...admin, role: "SUPPORT" });
    expect(await setUserFeature(ID, "FOLLOW_UP_NUDGE", false)).toBe("not_allowed");
    expect(order).toEqual([]);
    expect(setFeature).not.toHaveBeenCalled();
  });

  it("is a 404 for non-staff", async () => {
    requireStaff.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(setUserFeature(ID, "FOLLOW_UP_NUDGE", false)).rejects.toThrow("NOT_FOUND");
    expect(setFeature).not.toHaveBeenCalled();
  });

  it("ignores bad input and unknown users", async () => {
    findUnique.mockResolvedValue({ id: ID });
    expect(await setUserFeature("nope", "FOLLOW_UP_NUDGE", false)).toBe("failed");
    expect(await setUserFeature(ID, "ADMIN" as never, false)).toBe("failed");
    expect(await setUserFeature(ID, "FOLLOW_UP_NUDGE", "no" as never)).toBe("failed");
    findUnique.mockResolvedValue(null);
    expect(await setUserFeature(ID, "FOLLOW_UP_NUDGE", false)).toBe("failed");
    expect(order).toEqual([]);
  });

  it("says failed when the write fails", async () => {
    findUnique.mockResolvedValue({ id: ID });
    setFeature.mockRejectedValueOnce(new Error("db down"));
    expect(await setUserFeature(ID, "FOLLOW_UP_NUDGE", false)).toBe("failed");
  });
});
