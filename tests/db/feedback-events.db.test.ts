import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { FeedbackKind, RejectReason } from "@/generated/prisma/client";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.3 of tasks-0002: the new feedback kinds (PRD 0002 req. 53) and the database
// check that a rejection always has a reason and no other kind has any.

const db = createTestDb();
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

const event = (kind: FeedbackKind, reasons?: RejectReason[]) =>
  db.feedbackEvent.create({
    data: { userId, kind, category: "NEEDS_REPLY", ...(reasons ? { reasons } : {}) },
    select: { kind: true, reasons: true },
  });

describe("FeedbackEvent kinds and reasons (task 1.3)", () => {
  it("stores a rejection with its reasons", async () => {
    await expect(event("REJECTED", ["WRONG_CATEGORY", "OUT_OF_PERIOD"])).resolves.toEqual({
      kind: "REJECTED",
      reasons: ["WRONG_CATEGORY", "OUT_OF_PERIOD"],
    });
  });

  it.each(["REOPENED", "NOT_AN_EVENT", "DONE", "NOT_IMPORTANT"] as const)(
    "stores %s with no reasons by default",
    async (kind) => {
      await expect(event(kind)).resolves.toEqual({ kind, reasons: [] });
    },
  );

  it("refuses a rejection without a reason", async () => {
    await expect(event("REJECTED")).rejects.toThrow(/feedback_events_reasons_check/);
    await expect(event("REJECTED", [])).rejects.toThrow(/feedback_events_reasons_check/);
  });

  it("refuses reasons on any other kind", async () => {
    await expect(event("DONE", ["BAD_SUMMARY"])).rejects.toThrow(/feedback_events_reasons_check/);
  });
});
