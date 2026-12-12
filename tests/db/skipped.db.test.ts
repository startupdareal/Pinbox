import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteStatus, SkipReason } from "@/generated/prisma/client";
import { countSkipped } from "@/server/queries/board";
import { loadSkipped } from "@/server/queries/skipped";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function skipped(
  reason: SkipReason | null,
  at: string,
  opts: { status?: NoteStatus; owner?: string; subject?: string; onBoard?: boolean } = {},
) {
  const owner = opts.owner ?? userId;
  const when = new Date(at);
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: opts.subject ?? `Assunto ${seq}`,
      messageCount: 2,
      firstMessageAt: when,
      lastMessageAt: when,
      messages: {
        create: [
          {
            userId: owner,
            gmailMessageId: `m${seq}a`,
            sentAt: new Date(when.getTime() - 60_000),
            fromName: "Boletim",
            fromEmail: "News@Example.com",
            isFromUser: false,
            labelIds: [],
            attachmentNames: [],
          },
          {
            userId: owner,
            gmailMessageId: `m${seq}b`,
            sentAt: when,
            fromName: "Você",
            fromEmail: "voce@exemplo.com.br",
            isFromUser: true,
            labelIds: [],
            attachmentNames: [],
          },
        ],
      },
    },
  });
  const category = opts.onBoard ? "NEEDS_REPLY" : "SKIPPED";
  return db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory: category,
      category,
      skipReason: opts.onBoard ? null : reason,
      status: opts.status ?? "OPEN",
      title: "Título",
      summary: "Resumo",
      sortAt: when,
    },
  });
}

describe("loadSkipped (task 6.7)", () => {
  it("lists this user's open skipped notes, newest first, with subject, sender and reason", async () => {
    const older = await skipped("NEWSLETTER", "2026-12-01T10:00:00Z", { subject: "Edição #141" });
    const newer = await skipped("RECEIPT", "2026-12-09T10:00:00Z", { subject: "Recibo" });
    await skipped("PROMOTION", "2026-12-09T11:00:00Z", { status: "EXPIRED" });
    await skipped(null, "2026-12-09T11:00:00Z", { onBoard: true });
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await skipped("NEWSLETTER", "2026-12-09T12:00:00Z", { owner: other.id });

    const items = await loadSkipped(db, userId);
    expect(items).toEqual([
      {
        noteId: newer.id,
        threadId: newer.threadId,
        subject: "Recibo",
        // The newest message not from the user.
        sender: { name: "Boletim", email: "news@example.com" },
        reason: "RECEIPT",
        sortAt: "2026-12-09T10:00:00.000Z",
      },
      expect.objectContaining({ noteId: older.id, subject: "Edição #141", reason: "NEWSLETTER" }),
    ]);
  });

  it("calls a reasonless skipped note Other", async () => {
    await skipped(null, "2026-12-09T10:00:00Z");
    expect((await loadSkipped(db, userId))[0].reason).toBe("OTHER");
  });
});

describe("countSkipped", () => {
  it("counts open skipped notes per reason, with every reason present", async () => {
    await skipped("NEWSLETTER", "2026-12-01T10:00:00Z");
    await skipped("NEWSLETTER", "2026-12-02T10:00:00Z");
    await skipped("RECEIPT", "2026-12-03T10:00:00Z");
    await skipped(null, "2026-12-03T10:00:00Z");
    await skipped("PROMOTION", "2026-12-03T10:00:00Z", { status: "DONE" });
    expect(await countSkipped(db, userId)).toEqual({
      NEWSLETTER: 2,
      NOTIFICATION: 0,
      RECEIPT: 1,
      PROMOTION: 0,
      OTHER: 1,
    });
  });

  it("lists only threads inside the reading window (D7)", async () => {
    const recent = await skipped("NEWSLETTER", "2026-12-09T10:00:00Z");
    await skipped("NEWSLETTER", "2026-11-20T10:00:00Z");
    const items = await loadSkipped(db, userId, new Date("2026-12-03T00:00:00Z"));
    expect(items.map((item) => item.noteId)).toEqual([recent.id]);
  });
});
