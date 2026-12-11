import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteOverride, NoteStatus, SkipReason } from "@/generated/prisma/client";
import { applyCategorySwitches } from "@/server/notes/apply-switches";
import { updateSettings } from "@/server/settings/update";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let otherId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
  otherId = (
    await db.user.create({ data: { email: "outra@exemplo.com.br", settings: { create: {} } } })
  ).id;
});
afterAll(() => db.$disconnect());

/** A note as process-thread would write it with the default switches. */
async function note(
  llmCategory: NoteCategory,
  opts: {
    reason?: SkipReason;
    override?: NoteOverride;
    owner?: string;
    category?: NoteCategory;
    status?: NoteStatus;
  } = {},
) {
  seq += 1;
  const owner = opts.owner ?? userId;
  const at = new Date("2026-12-09T12:00:00Z");
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `g${seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  const category = opts.category ?? llmCategory;
  const created = await db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory,
      llmSkipReason: opts.reason ?? null,
      category,
      skipReason: category === "SKIPPED" ? (opts.reason ?? "OTHER") : null,
      override: opts.override ?? "NONE",
      status: opts.status ?? "OPEN",
      title: `Nota ${seq}`,
      summary: "…",
      sortAt: at,
    },
  });
  return created.id;
}

const place = async (id: string) =>
  db.note.findUniqueOrThrow({ where: { id }, select: { category: true, skipReason: true } });

describe("applyCategorySwitches (D13; task 10.3)", () => {
  it("sends a switched-off category to Skipped as Other, and brings it back when on", async () => {
    const reply = await note("NEEDS_REPLY");
    const deadline = await note("DEADLINE");

    await db.settings.update({ where: { userId }, data: { showNeedsReply: false } });
    await expect(applyCategorySwitches(db, userId)).resolves.toBe(1);
    expect(await place(reply)).toEqual({ category: "SKIPPED", skipReason: "OTHER" });
    expect(await place(deadline)).toEqual({ category: "DEADLINE", skipReason: null });

    await db.settings.update({ where: { userId }, data: { showNeedsReply: true } });
    await expect(applyCategorySwitches(db, userId)).resolves.toBe(1);
    expect(await place(reply)).toEqual({ category: "NEEDS_REPLY", skipReason: null });
  });

  it("puts newsletters and promotions on the board as Good to know, and takes them back", async () => {
    const newsletter = await note("SKIPPED", { reason: "NEWSLETTER" });
    const promotion = await note("SKIPPED", { reason: "PROMOTION" });
    const receipt = await note("SKIPPED", { reason: "RECEIPT" });

    await db.settings.update({ where: { userId }, data: { showNewsletters: true } });
    await expect(applyCategorySwitches(db, userId)).resolves.toBe(2);
    expect(await place(newsletter)).toEqual({ category: "GOOD_TO_KNOW", skipReason: null });
    expect(await place(promotion)).toEqual({ category: "GOOD_TO_KNOW", skipReason: null });
    expect(await place(receipt)).toEqual({ category: "SKIPPED", skipReason: "RECEIPT" });

    await db.settings.update({ where: { userId }, data: { showNewsletters: false } });
    await applyCategorySwitches(db, userId);
    // The LLM's own reason comes back, not "Other".
    expect(await place(newsletter)).toEqual({ category: "SKIPPED", skipReason: "NEWSLETTER" });
    expect(await place(promotion)).toEqual({ category: "SKIPPED", skipReason: "PROMOTION" });
  });

  it("leaves notes with feedback alone, and other users' notes too", async () => {
    const kept = await note("NEEDS_REPLY", { override: "SHOULD_BE_ON_BOARD" });
    const dismissed = await note("GOOD_TO_KNOW", {
      override: "NOT_IMPORTANT",
      category: "SKIPPED",
    });
    const others = await note("NEEDS_REPLY", { owner: otherId });

    await db.settings.update({
      where: { userId },
      data: { showNeedsReply: false, showGoodToKnow: true },
    });
    await expect(applyCategorySwitches(db, userId)).resolves.toBe(0);
    expect(await place(kept)).toEqual({ category: "NEEDS_REPLY", skipReason: null });
    expect(await place(dismissed)).toEqual({ category: "SKIPPED", skipReason: "OTHER" });
    expect(await place(others)).toEqual({ category: "NEEDS_REPLY", skipReason: null });
  });

  it("leaves rejected notes alone (D41)", async () => {
    const rejected = await note("NEEDS_REPLY", { status: "REJECTED" });
    await db.settings.update({ where: { userId }, data: { showNeedsReply: false } });
    await expect(applyCategorySwitches(db, userId)).resolves.toBe(0);
    expect(await place(rejected)).toEqual({ category: "NEEDS_REPLY", skipReason: null });
  });
});

describe("updateSettings moves notes only for a switch change", () => {
  it("applies the switches when one changes", async () => {
    const action = await note("NEEDS_ACTION");
    await expect(updateSettings(db, userId, { showNeedsAction: false })).resolves.toMatchObject({
      ok: true,
      movedNotes: 1,
    });
    expect(await place(action)).toEqual({ category: "SKIPPED", skipReason: "OTHER" });
  });

  it("doesn't touch notes for other fields", async () => {
    const action = await note("NEEDS_ACTION");
    // Out of step on purpose: only a switch change would fix it.
    await db.settings.update({ where: { userId }, data: { showNeedsAction: false } });
    await expect(updateSettings(db, userId, { tiltNotes: false })).resolves.toMatchObject({
      ok: true,
      movedNotes: 0,
    });
    expect(await place(action)).toEqual({ category: "NEEDS_ACTION", skipReason: null });
  });
});
