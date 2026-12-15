import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn(async () => ({}));
const updateMany = vi.fn(async () => ({ count: 1 }));
const getCurrentUser = vi.fn();
vi.mock("@/server/db", () => ({ getDb: () => ({ funnelEvent: { create, updateMany } }) }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser }));

const { POST } = await import("./route");

const ID = "5b0f9e8a-3c2d-4e1f-9a8b-7c6d5e4f3a2b";
let ipCounter = 0;
const post = (body: unknown, ip = `203.0.113.${++ipCounter % 250}`) =>
  POST(
    new Request("http://localhost:3000/api/funnel", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  create.mockClear();
  updateMany.mockClear();
  getCurrentUser.mockReset();
});

describe("POST /api/funnel (PRD 0006 req. 6, D136)", () => {
  it("stores a browser event with its session id, and no IP, user or cookie", async () => {
    const response = await post({ name: "LANDING_VIEW", sessionId: ID });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(create).toHaveBeenCalledWith({
      data: { name: "LANDING_VIEW", sessionId: ID, at: expect.any(Date) },
    });
    expect(JSON.stringify(create.mock.calls)).not.toContain("203.0.113");
  });

  it.each([
    ["a server-only event", { name: "CONSENT_GRANTED", sessionId: ID }],
    ["an unknown event", { name: "PAGE_VIEW", sessionId: ID }],
    ["a bad session id", { name: "LANDING_VIEW", sessionId: "abc" }],
    ["an extra field", { name: "LANDING_VIEW", sessionId: ID, userId: "u1" }],
    ["not JSON", "{oops"],
  ])("refuses %s", async (_label, body) => {
    expect((await post(body)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a body over 1 KB", async () => {
    expect((await post("x".repeat(2000))).status).toBe(413);
  });

  it("limits each IP to 60 a minute", async () => {
    const ip = "198.51.100.7";
    for (let i = 0; i < 60; i++) await post({ name: "VIDEO_PLAY", sessionId: ID }, ip);
    expect((await post({ name: "VIDEO_PLAY", sessionId: ID }, ip)).status).toBe(429);
    expect((await post({ name: "VIDEO_PLAY", sessionId: ID }, "198.51.100.8")).status).toBe(204);
  });

  it("links a tab to the signed-in user's signup (D133), and refuses it signed out", async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    expect((await post({ link: ID })).status).toBe(401);
    expect(updateMany).not.toHaveBeenCalled();
    getCurrentUser.mockResolvedValueOnce({ id: "u1" });
    expect((await post({ link: ID })).status).toBe(204);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        userId: "u1",
        name: "CONSENT_GRANTED",
        sessionId: null,
        at: { gte: expect.any(Date) },
      },
      data: { sessionId: ID },
    });
  });

  it('stores "Assine agora" with the user id only, and refuses it signed out (D243)', async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    expect((await post({ name: "UPGRADE_CLICK" })).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
    getCurrentUser.mockResolvedValueOnce({ id: "u1" });
    expect((await post({ name: "UPGRADE_CLICK" })).status).toBe(204);
    expect(create).toHaveBeenCalledWith({
      data: { name: "UPGRADE_CLICK", userId: "u1", at: expect.any(Date) },
    });
    // Not as an anonymous browser event, and nothing else rides along.
    expect((await post({ name: "UPGRADE_CLICK", sessionId: ID })).status).toBe(400);
    expect((await post({ name: "UPGRADE_CLICK", userId: "u2" })).status).toBe(400);
  });
});
