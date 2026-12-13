import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { runGrant } from "@/server/admin/grant";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.2 of tasks-0006: `pnpm admin:grant` (PRD 0006 req. 1, D160).

const db = createTestDb();
let userId: string;
const email = "ana@pinbox.example";

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email } })).id;
});
afterAll(() => db.$disconnect());

const staff = () =>
  db.staffMember.findMany({ select: { userId: true, role: true, createdBy: true } });

describe("runGrant", () => {
  it("grants a role to someone who signed in, ignoring the email's case", async () => {
    const result = await runGrant(db, {
      kind: "grant",
      email: "Ana@Pinbox.example",
      role: "ADMIN",
    });
    expect(result).toEqual({ ok: true, message: "Acesso de equipe concedido: ADMIN." });
    expect(await staff()).toEqual([{ userId, role: "ADMIN", createdBy: "cli" }]);
  });

  it("changes the role when run again", async () => {
    await runGrant(db, { kind: "grant", email, role: "ADMIN" });
    expect(await runGrant(db, { kind: "grant", email, role: "SUPPORT" })).toEqual({
      ok: true,
      message: "Papel alterado de ADMIN para SUPPORT.",
    });
    expect(await runGrant(db, { kind: "grant", email, role: "SUPPORT" })).toMatchObject({
      message: "Já era da equipe como SUPPORT.",
    });
    expect(await staff()).toEqual([{ userId, role: "SUPPORT", createdBy: "cli" }]);
  });

  it("removes a staff member", async () => {
    await runGrant(db, { kind: "grant", email, role: "SUPPORT" });
    expect(await runGrant(db, { kind: "remove", email })).toEqual({
      ok: true,
      message: "Acesso de equipe removido.",
    });
    expect(await staff()).toEqual([]);
    expect(await runGrant(db, { kind: "remove", email })).toMatchObject({
      message: "Essa conta não era da equipe.",
    });
  });

  it("refuses an email nobody signed in with", async () => {
    const result = await runGrant(db, {
      kind: "grant",
      email: "ninguem@exemplo.com",
      role: "ADMIN",
    });
    expect(result.ok).toBe(false);
    expect(await staff()).toEqual([]);
  });
});
