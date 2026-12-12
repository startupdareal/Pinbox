import { describe, expect, it } from "vitest";
import { contactsView, matchesContact, type ContactRow } from "./contacts";

const row = (r: Partial<ContactRow> & Pick<ContactRow, "id">): ContactRow => ({
  name: null,
  email: `${r.id}@exemplo.com`,
  company: null,
  lastEmail: "Hoje",
  threads: 1,
  openTopic: null,
  status: { kind: "UP_TO_DATE", label: "Em dia" },
  ...r,
});

const dana = row({
  id: "dana",
  name: "Dana Reyes",
  company: "Northwind",
  openTopic: { title: "Renovação do 1º tri", threadId: "t1" },
  status: { kind: "WAITING_ON_YOU", label: "Esperando por você" },
});
const marco = row({
  id: "marco",
  name: "Marco Lindqvist",
  company: "Lindqvist Contabilidade",
  status: { kind: "DEADLINE", label: "Prazo 14/12" },
});
const sam = row({ id: "sam", name: "Sam Okafor" });

describe("matchesContact (PRD req. 39)", () => {
  it.each([
    ["dana", true],
    ["NORTHWIND", true],
    ["renovacao", true], // the open topic, without accents
    ["dana renovação", true],
    ["dana@exemplo", true],
    ["marco", false],
    ["", true],
  ])("%s → %s", (query, expected) => expect(matchesContact(dana, query)).toBe(expected));
});

describe("contactsView", () => {
  const rows = [dana, marco, sam];

  it("counts every status, whatever the search", () => {
    expect(contactsView(rows, "ALL", "dana").counts).toEqual({
      ALL: 3,
      WAITING_ON_YOU: 1,
      DEADLINE: 1,
      NEEDS_ACTION: 0,
      AWAITING_REPLY: 0,
      OUT_OF_TOUCH: 0,
      UP_TO_DATE: 1,
    });
  });

  it("filters by status and search, keeping the order", () => {
    expect(contactsView(rows, "ALL", "").rows.map((r) => r.id)).toEqual(["dana", "marco", "sam"]);
    expect(contactsView(rows, "DEADLINE", "").rows.map((r) => r.id)).toEqual(["marco"]);
    expect(contactsView(rows, "DEADLINE", "dana").rows).toEqual([]);
    expect(contactsView(rows, "ALL", "contabilidade").rows.map((r) => r.id)).toEqual(["marco"]);
  });
});
