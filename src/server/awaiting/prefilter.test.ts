import { describe, expect, it } from "vitest";
import {
  awaitingCandidate,
  lastRealMessage,
  recipientsOf,
  type PrefilterMessage,
} from "./prefilter";

const ME = "voce@exemplo.com.br";
const now = new Date("2026-12-09T15:00:00Z");
const on = { showAwaitingReply: true, readWindowDays: 7 } as const;

const to = (...emails: string[]) => emails.map((email) => ({ name: null, email }));
const msg = (over: Partial<PrefilterMessage> = {}): PrefilterMessage => ({
  sentAt: new Date("2026-12-08T12:00:00Z"),
  isFromUser: true,
  isAutoReply: false,
  isBounce: false,
  to: to("tomas@northwind.example"),
  cc: [],
  ...over,
});
const inbound = (over: Partial<PrefilterMessage> = {}) =>
  msg({ isFromUser: false, to: to(ME), sentAt: new Date("2026-12-07T12:00:00Z"), ...over });

describe("awaitingCandidate (PRD 0005 req. 7)", () => {
  it("lets in a recent email the user sent to someone who hasn't answered", () => {
    expect(awaitingCandidate([msg()], on, ME, now)).toEqual({ candidate: true });
    expect(awaitingCandidate([inbound(), msg()], on, ME, now)).toEqual({ candidate: true });
  });

  it("is off when the switch is off", () => {
    expect(awaitingCandidate([msg()], { ...on, showAwaitingReply: false }, ME, now)).toEqual({
      candidate: false,
      reason: "switched_off",
    });
  });

  it("needs the user's message to be the last one", () => {
    const later = inbound({ sentAt: new Date("2026-12-09T09:00:00Z") });
    expect(awaitingCandidate([msg(), later], on, ME, now)).toMatchObject({
      reason: "last_not_from_user",
    });
    expect(awaitingCandidate([], on, ME, now)).toMatchObject({ reason: "last_not_from_user" });
  });

  it("skips automatic replies and bounces when finding the last message (D100)", () => {
    const ooo = inbound({ isAutoReply: true, sentAt: new Date("2026-12-09T09:00:00Z") });
    const bounce = inbound({ isBounce: true, sentAt: new Date("2026-12-09T10:00:00Z") });
    expect(awaitingCandidate([msg(), ooo, bounce], on, ME, now)).toEqual({ candidate: true });
  });

  it("needs the send inside the saved reading window", () => {
    const old = msg({ sentAt: new Date("2026-12-01T12:00:00Z") });
    expect(awaitingCandidate([old], on, ME, now)).toMatchObject({ reason: "outside_window" });
    expect(awaitingCandidate([old], { ...on, readWindowDays: 15 }, ME, now)).toEqual({
      candidate: true,
    });
  });

  it("refuses an email only to the user, or only to no-reply addresses", () => {
    expect(awaitingCandidate([msg({ to: to(ME) })], on, ME, now)).toMatchObject({
      reason: "no_recipient",
    });
    const robots = msg({ to: to("noreply@banco.example"), cc: to("notifications@github.com") });
    expect(awaitingCandidate([robots], on, ME, now)).toMatchObject({ reason: "no_reply_only" });
    // One real person among them is enough.
    const mixed = msg({ to: to("noreply@banco.example", "ana@empresa.example") });
    expect(awaitingCandidate([mixed], on, ME, now)).toEqual({ candidate: true });
  });

  it("allows at most 10 recipients in To + Cc, not counting the user (D94)", () => {
    const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}@empresa.example`);
    const ten = msg({ to: to(...people(6)), cc: to(...people(10).slice(6), ME) });
    expect(awaitingCandidate([ten], on, ME, now)).toEqual({ candidate: true });
    const eleven = msg({ to: to(...people(11)) });
    expect(awaitingCandidate([eleven], on, ME, now)).toMatchObject({
      reason: "too_many_recipients",
    });
  });
});

describe("helpers", () => {
  it("lastRealMessage ignores trailing automatic messages", () => {
    const sent = msg();
    expect(lastRealMessage([sent, inbound({ isBounce: true })])).toBe(sent);
    expect(lastRealMessage([inbound({ isAutoReply: true })])).toBeNull();
  });

  it("recipientsOf lowercases, dedupes and drops the user", () => {
    const m = msg({
      to: to("Ana@Empresa.example", ME.toUpperCase()),
      cc: to("ana@empresa.example"),
    });
    expect(recipientsOf(m, ME)).toEqual(["ana@empresa.example"]);
  });
});
