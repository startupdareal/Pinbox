import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
const redirect = vi.fn((url: string) => {
  // next/navigation's redirect() throws to stop rendering; mimic that.
  throw new Error(`REDIRECT ${url}`);
});

const io = vi.fn(async () => {});

vi.mock("./config", () => ({ auth }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ io }));
const after = vi.fn();
const recordActivity = vi.fn(async () => {});
vi.mock("next/server", () => ({ after }));
vi.mock("../activity/record", () => ({ recordActivity }));
vi.mock("../db", () => ({ getDb: () => "db" }));

const { getCurrentUser, requireUser, unauthorized } = await import("./session");

const user = { id: "u1", email: "ana@empresa.com.br", name: "Ana", image: null };

beforeEach(() => {
  auth.mockReset();
  redirect.mockClear();
});

describe("getCurrentUser", () => {
  it("returns the session's user", async () => {
    auth.mockResolvedValue({ expires: "2027-01-01T00:00:00.000Z", user });
    expect(await getCurrentUser()).toEqual(user);
  });

  it("marks the read as request-time work before calling Auth.js (Cache Components)", async () => {
    const order: string[] = [];
    io.mockImplementationOnce(async () => void order.push("io"));
    auth.mockImplementationOnce(async () => (order.push("auth"), null));
    await getCurrentUser();
    expect(order).toEqual(["io", "auth"]);
  });

  it.each([
    ["no session", null],
    ["a session without a user id", { expires: "x", user: { email: "a@b.c" } }],
  ])("returns null for %s", async (_, session) => {
    auth.mockResolvedValue(session);
    expect(await getCurrentUser()).toBeNull();
  });
});

describe("requireUser", () => {
  it("returns the user when signed in", async () => {
    auth.mockResolvedValue({ expires: "x", user });
    expect(await requireUser()).toEqual(user);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sends anyone else to /entrar", async () => {
    auth.mockResolvedValue(null);
    await expect(requireUser()).rejects.toThrow("REDIRECT /entrar");
    expect(redirect).toHaveBeenCalledWith("/entrar");
  });
});

describe("unauthorized", () => {
  it("answers 401 with a JSON body, for route handlers", async () => {
    const response = unauthorized();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });
});

describe("activity (PRD 0006 req. 5, D135)", () => {
  beforeEach(() => {
    after.mockReset();
    recordActivity.mockClear();
  });

  it("records the signed-in user as active, after the response", async () => {
    auth.mockResolvedValue({ expires: "2027-01-01T00:00:00.000Z", user });
    await getCurrentUser();
    expect(after).toHaveBeenCalledTimes(1);
    expect(recordActivity).not.toHaveBeenCalled();
    await after.mock.calls[0][0]();
    expect(recordActivity).toHaveBeenCalledWith("db", "u1");
  });

  it("records nothing without a session", async () => {
    auth.mockResolvedValue(null);
    await getCurrentUser();
    expect(after).not.toHaveBeenCalled();
  });
});
