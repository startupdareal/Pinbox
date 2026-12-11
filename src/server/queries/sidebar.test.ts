import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadSidebar } from "./sidebar";

function fakeDb(account: { email: string } | null, boards: { id: string; name: string }[]) {
  const findUnique = vi.fn().mockResolvedValue(account);
  const findMany = vi.fn().mockResolvedValue(boards);
  const db = {
    googleAccount: { findUnique },
    customBoard: { findMany },
    settings: { findUnique: vi.fn().mockResolvedValue(null) },
  } as unknown as Pick<PrismaClient, "googleAccount" | "customBoard" | "settings">;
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
});
