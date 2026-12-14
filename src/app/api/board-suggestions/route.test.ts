import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const readSuggestionBatch = vi.fn();
const markSuggestionsShown = vi.fn();
const getFeatures = vi.fn();
vi.mock("@/server/auth/session", () => ({
  getCurrentUser,
  unauthorized: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("@/server/boards/suggest", () => ({ readSuggestionBatch, markSuggestionsShown }));
vi.mock("@/server/db", () => ({ getDb: () => ({}) }));
vi.mock("@/server/account/features", () => ({
  getFeatures,
  featureLocked: () => Response.json({ error: "FEATURE_LOCKED" }, { status: 403 }),
}));

const { GET } = await import("./route");
const { POST } = await import("./seen/route");

const USER = { id: "0193c0de-0000-7000-8000-0000000000aa" };
const BATCH = "0193c0de-0000-7000-8000-000000000001";
const get = (query: string) =>
  GET(new NextRequest(`http://localhost/api/board-suggestions${query}`));
const post = (body: string) =>
  POST(new Request("http://localhost/api/board-suggestions/seen", { method: "POST", body }));

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue(USER);
  readSuggestionBatch.mockResolvedValue({ state: "running" });
  getFeatures.mockResolvedValue({ followUpNudge: true, boardSuggestions: true });
});

describe("with the feature off (PRD 0010 req. 16)", () => {
  beforeEach(() => {
    getFeatures.mockResolvedValue({ followUpNudge: true, boardSuggestions: false });
  });

  it("the poll is a 403 FEATURE_LOCKED and reads nothing", async () => {
    const response = await get(`?batch=${BATCH}`);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "FEATURE_LOCKED" });
    expect(getFeatures).toHaveBeenCalledWith(USER.id);
    expect(readSuggestionBatch).not.toHaveBeenCalled();
  });

  it("seen is a 403 FEATURE_LOCKED and writes nothing", async () => {
    const response = await post(JSON.stringify({ ids: [BATCH] }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "FEATURE_LOCKED" });
    expect(markSuggestionsShown).not.toHaveBeenCalled();
  });
});

describe("GET /api/board-suggestions (req. 16, D202)", () => {
  it("needs a session", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await get(`?batch=${BATCH}`)).status).toBe(401);
    expect(readSuggestionBatch).not.toHaveBeenCalled();
  });

  it("refuses a missing or malformed batch id", async () => {
    expect((await get("")).status).toBe(400);
    expect((await get("?batch=abc")).status).toBe(400);
  });

  it("reads the signed-in user's batch, uncached", async () => {
    const response = await get(`?batch=${BATCH}`);
    expect(await response.json()).toEqual({ state: "running" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(readSuggestionBatch).toHaveBeenCalledWith(USER.id, BATCH);
  });
});

describe("POST /api/board-suggestions/seen (req. 23)", () => {
  it("needs a session", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await post(JSON.stringify({ ids: [BATCH] }))).status).toBe(401);
  });

  it("refuses bad bodies", async () => {
    for (const body of [
      "no json",
      "{}",
      JSON.stringify({ ids: [] }),
      JSON.stringify({ ids: ["x"] }),
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect((await post(JSON.stringify({ ids: [BATCH, BATCH, BATCH, BATCH] }))).status).toBe(400);
    expect((await post("x".repeat(2000))).status).toBe(413);
    expect(markSuggestionsShown).not.toHaveBeenCalled();
  });

  it("marks the user's cards as shown", async () => {
    expect((await post(JSON.stringify({ ids: [BATCH] }))).status).toBe(204);
    expect(markSuggestionsShown).toHaveBeenCalledWith({}, USER.id, [BATCH]);
  });
});
