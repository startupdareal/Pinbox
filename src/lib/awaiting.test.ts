import { describe, expect, it } from "vitest";
import {
  DEFAULT_FOLLOW_UP_DAYS,
  FOLLOW_UP_DAYS,
  awaitingState,
  dueAtFor,
  isFollowUpDays,
  waitingSince,
} from "./awaiting";

describe("follow-up wait (PRD 0005 req. 3, D89)", () => {
  it("offers 2, 3, 5 or 7 business days, 3 by default", () => {
    expect(FOLLOW_UP_DAYS).toEqual([2, 3, 5, 7]);
    expect(DEFAULT_FOLLOW_UP_DAYS).toBe(3);
    expect([1, 2, 3, 4, 5, 6, 7, 8].filter(isFollowUpDays)).toEqual([2, 3, 5, 7]);
  });
});

describe("the post-it's state (req. 11, 13)", () => {
  const sentAt = new Date("2026-12-03T17:00:00Z"); // Wednesday 14:00 in São Paulo

  it("waits from the send, or from the last follow-up", () => {
    expect(waitingSince({ sentAt, lastNudgeAt: null })).toBe(sentAt);
    const nudge = new Date("2026-12-05T12:00:00Z");
    expect(waitingSince({ sentAt, lastNudgeAt: nudge })).toBe(nudge);
  });

  it("is due N business days later", () => {
    expect(dueAtFor({ sentAt, lastNudgeAt: null }, 3, "America/Sao_Paulo").toISOString()).toBe(
      "2026-12-08T17:00:00.000Z",
    );
    // A follow-up on Saturday 05/12 09:00 restarts it: + 3 = Wednesday 09/12 09:00.
    const lastNudgeAt = new Date("2026-12-05T12:00:00Z");
    expect(dueAtFor({ sentAt, lastNudgeAt }, 3, "America/Sao_Paulo").toISOString()).toBe(
      "2026-12-09T12:00:00.000Z",
    );
  });

  it("is Aguardando before dueAt, Hora de cobrar from it, Não foi entregue after a bounce", () => {
    const dueAt = new Date("2026-12-08T17:00:00Z");
    const open = { outcome: "OPEN" as const, dueAt };
    expect(awaitingState(open, new Date("2026-12-08T16:59:59Z"))).toBe("WAITING");
    expect(awaitingState(open, dueAt)).toBe("DUE");
    expect(awaitingState({ outcome: "BOUNCED", dueAt }, new Date("2026-12-04T00:00:00Z"))).toBe(
      "UNDELIVERED",
    );
  });
});
