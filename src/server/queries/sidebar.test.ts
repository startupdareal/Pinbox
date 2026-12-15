import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadSidebar } from "./sidebar";

function fakeDb(
  account: { email: string } | null,
  boards: { id: string; name: string }[],
  llm: { status: string } | null = null,
  off: string[] = [],
) {
  const findUnique = vi.fn().mockResolvedValue(account);
  const findMany = vi.fn().mockResolvedValue(boards);
  const db = {
    googleAccount: { findUnique },
    customBoard: { findMany },
    settings: { findUnique: vi.fn().mockResolvedValue(null) },
    llmConnection: { findUnique: vi.fn().mockResolvedValue(llm) },
    userFeature: { findMany: vi.fn().mockResolvedValue(off.map((feature) => ({ feature }))) },
  } as unknown as Pick<
    PrismaClient,
    "googleAccount" | "customBoard" | "settings" | "llmConnection" | "userFeature"
  >;
  return { db, findUnique, findMany };
}

const user = { id: "u1", email: "ana@gmail.com" };

describe("loadSidebar", () => {
  it("shows the connected Gmail address and the user's boards", async () => {
    const boards = [{ id: "b1", name: "Mudança de janeiro" }];
    const { db } = fakeDb({ email: "ana@empresa.com.br" }, boards);
    expect(await loadSidebar(db, user)).toMatchObject({ email: "ana@empresa.com.br", boards });
  });

  it("falls back to the sign-in email without a Google account row", async () => {
    const { db } = fakeDb(null, []);
    expect(await loadSidebar(db, user)).toMatchObject({
      email: "ana@gmail.com",
      boards: [],
      sync: { account: "NONE" },
    });
  });

  it("only ever asks for this user's data, oldest board first", async () => {
    const { db, findUnique, findMany } = fakeDb(null, []);
    await loadSidebar(db, user);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1" } }));
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" }, orderBy: { createdAt: "asc" } }),
    );
  });

  it("selects only the fields the sidebar shows", async () => {
    const { db, findUnique, findMany } = fakeDb(null, []);
    await loadSidebar(db, user);
    expect(findUnique.mock.calls[0][0].select).toEqual({ email: true });
    expect(findMany.mock.calls[0][0].select).toEqual({ id: true, name: true });
  });

  it('offers "Sugerir quadros" only with a working AI connection (PRD 0008 req. 4)', async () => {
    expect((await loadSidebar(fakeDb(null, []).db, user)).canSuggest).toBe(false);
    expect((await loadSidebar(fakeDb(null, [], { status: "ERROR" }).db, user)).canSuggest).toBe(
      false,
    );
    expect((await loadSidebar(fakeDb(null, [], { status: "CONNECTED" }).db, user)).canSuggest).toBe(
      true,
    );
  });

  it("locks the button when the feature is off, whatever the AI's state (PRD 0010, D244)", async () => {
    const on = await loadSidebar(fakeDb(null, [], { status: "CONNECTED" }).db, user);
    expect(on.suggestLocked).toBe(false);
    const off = await loadSidebar(fakeDb(null, [], null, ["BOARD_SUGGESTIONS"]).db, user);
    expect(off).toMatchObject({ suggestLocked: true, canSuggest: false });
  });
});
