import { describe, expect, it } from "vitest";
import { contactStatusLabel as contactLabel } from "@/lib/copy";
import { contactStatus, type StatusNote } from "./status";

const now = new Date("2026-12-10T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
const note = (category: StatusNote["category"], extra: Partial<StatusNote> = {}): StatusNote => ({
  category,
  status: "OPEN",
  dueDate: null,
  ...extra,
});
const recent = { lastEmailAt: daysAgo(1), emailsFromUser: 5 };
const status = (notes: StatusNote[], contact = recent) =>
  contactLabel(contactStatus({ notes, ...contact }, now));

describe("contactStatus (PRD req. 38)", () => {
  it("Esperando por você: an open Needs reply note", () => {
    expect(status([note("NEEDS_REPLY")])).toBe("Esperando por você");
  });

  it("Prazo dd/mm: the earliest open deadline", () => {
    expect(
      status([
        note("DEADLINE", { dueDate: new Date("2026-12-31") }),
        note("DEADLINE", { dueDate: new Date("2026-12-14") }),
      ]),
    ).toBe("Prazo 14/12");
  });

  it("Precisa de ação: an open Needs action note", () => {
    expect(status([note("NEEDS_ACTION")])).toBe("Precisa de ação");
  });

  it("Sem contato: no email in 30 days, after at least 3 from the user", () => {
    expect(status([], { lastEmailAt: daysAgo(31), emailsFromUser: 3 })).toBe("Sem contato");
  });

  it("Em dia: no open notes", () => {
    expect(status([])).toBe("Em dia");
  });

  describe("order", () => {
    it("Esperando por você beats a deadline and an action", () => {
      expect(
        status([
          note("NEEDS_ACTION"),
          note("DEADLINE", { dueDate: new Date("2026-12-11") }),
          note("NEEDS_REPLY"),
        ]),
      ).toBe("Esperando por você");
    });

    it("a deadline beats an action", () => {
      expect(
        status([note("NEEDS_ACTION"), note("DEADLINE", { dueDate: new Date("2026-12-20") })]),
      ).toBe("Prazo 20/12");
    });

    it("any open note beats Sem contato", () => {
      const quiet = { lastEmailAt: daysAgo(60), emailsFromUser: 10 };
      expect(status([note("NEEDS_ACTION")], quiet)).toBe("Precisa de ação");
    });

    it("Sem contato beats Em dia", () => {
      const quiet = { lastEmailAt: daysAgo(60), emailsFromUser: 10 };
      expect(status([note("GOOD_TO_KNOW")], quiet)).toBe("Sem contato");
    });
  });

  describe("what doesn't count", () => {
    it.each(["DONE", "EXPIRED"] as const)("a %s note", (noteStatus) => {
      expect(status([note("NEEDS_REPLY", { status: noteStatus })])).toBe("Em dia");
    });

    it("skipped and Good to know notes", () => {
      expect(status([note("SKIPPED"), note("GOOD_TO_KNOW")])).toBe("Em dia");
    });

    it("a deadline without a date counts as an action (data before D22)", () => {
      expect(status([note("DEADLINE")])).toBe("Precisa de ação");
    });
  });

  describe("Sem contato's edges", () => {
    it("not with fewer than 3 emails from the user", () => {
      expect(status([], { lastEmailAt: daysAgo(90), emailsFromUser: 2 })).toBe("Em dia");
    });

    it("not at exactly 30 days", () => {
      expect(status([], { lastEmailAt: daysAgo(30), emailsFromUser: 3 })).toBe("Em dia");
    });
  });
});

describe("Aguardando resposta (PRD 0005 req. 32)", () => {
  const owes = (
    notes: StatusNote[],
    contact: { lastEmailAt: Date; emailsFromUser: number } = recent,
  ) => contactLabel(contactStatus({ notes, ...contact, owesReply: true }, now));

  it("comes after Precisa de ação and before Sem contato", () => {
    expect(owes([])).toBe("Aguardando resposta");
    expect(owes([note("NEEDS_ACTION")])).toBe("Precisa de ação");
    expect(owes([], { lastEmailAt: daysAgo(31), emailsFromUser: 3 })).toBe("Aguardando resposta");
  });
});
