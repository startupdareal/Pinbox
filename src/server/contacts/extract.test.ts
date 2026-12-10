import { describe, expect, it } from "vitest";
import { companyFromDomain, isNoReply, threadPeople, type ContactMessage } from "./extract";

describe("isNoReply (PRD req. 36)", () => {
  it.each([
    "no-reply@empresa.com",
    "noreply@empresa.com",
    "no_reply@empresa.com",
    "donotreply@empresa.com",
    "do-not-reply@empresa.com",
    "notifications@github.com",
    "notification@empresa.com",
    "nao-responda@banco.com.br",
    "naoresponda@banco.com.br",
    "mailer-daemon@googlemail.com",
    "postmaster@empresa.com",
    "bounce@empresa.com",
    "noreply-12345@empresa.com",
    "info-noreply@empresa.com",
    "NoReply@Empresa.com",
  ])("skips %s", (email) => expect(isNoReply(email)).toBe(true));

  it.each(["dana@northwind.com", "reply@empresa.com", "noah@empresa.com", "notas@empresa.com"])(
    "keeps %s",
    (email) => expect(isNoReply(email)).toBe(false),
  );
});

describe("companyFromDomain (D16)", () => {
  it.each([
    ["dana@northwind.com", "Northwind"],
    ["ana@acme.com.br", "Acme"],
    ["ana@mail.acme.com.br", "Acme"],
    ["joao@sales.contoso.io", "Contoso"],
    ["x@acme-corp.com", "Acme Corp"],
    ["x@fapesp.org.br", "Fapesp"],
    ["x@bbc.co.uk", "Bbc"],
    ["x@usp.br", "Usp"],
  ])("%s → %s", (email, company) => expect(companyFromDomain(email)).toBe(company));

  it.each([
    "a@gmail.com",
    "a@hotmail.com",
    "a@outlook.com",
    "a@uol.com.br",
    "a@bol.com.br",
    "a@icloud.com",
    "nada",
    "a@localhost",
  ])("shows nothing for %s", (email) => expect(companyFromDomain(email)).toBeNull());
});

const ME = "voce@exemplo.com.br";
const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T10:00:00Z`);
const msg = (m: Partial<ContactMessage> & Pick<ContactMessage, "from">): ContactMessage => ({
  sentAt: at(1),
  to: [],
  cc: [],
  isFromUser: false,
  ...m,
});

describe("threadPeople (PRD req. 36)", () => {
  it("collects From, To and Cc, without the user or no-reply senders", () => {
    const people = threadPeople(
      [
        msg({
          from: { name: "Dana Reyes", email: "dana@northwind.com" },
          to: [{ name: "Você", email: ME }],
          cc: [{ name: "Tomás", email: "tomas@northwind.com" }],
          sentAt: at(2),
        }),
        msg({
          from: { name: "GitHub", email: "notifications@github.com" },
          to: [{ name: null, email: ME }],
        }),
      ],
      ME,
    );
    expect(people.map((p) => p.email).sort()).toEqual([
      "dana@northwind.com",
      "tomas@northwind.com",
    ]);
  });

  it("leaves out any address the user sent from (an alias)", () => {
    const people = threadPeople(
      [
        msg({
          from: { name: "Eu", email: "alias@exemplo.com.br" },
          to: [{ name: "Dana", email: "dana@northwind.com" }],
          isFromUser: true,
        }),
        msg({
          from: { name: "Dana", email: "dana@northwind.com" },
          to: [{ name: null, email: "alias@exemplo.com.br" }],
        }),
      ],
      ME,
    );
    expect(people.map((p) => p.email)).toEqual(["dana@northwind.com"]);
  });

  it("keeps the newest time each person appeared, and counts the user's emails to them", () => {
    const people = threadPeople(
      [
        msg({
          from: { name: "Dana", email: "dana@northwind.com" },
          to: [{ name: null, email: ME }],
          sentAt: at(1),
        }),
        msg({
          from: { name: null, email: ME },
          to: [{ name: null, email: "dana@northwind.com" }],
          // Listed twice in one message: counted once.
          cc: [
            { name: null, email: "dana@northwind.com" },
            { name: null, email: "tomas@northwind.com" },
          ],
          isFromUser: true,
          sentAt: at(3),
        }),
        msg({
          from: { name: null, email: ME },
          to: [{ name: null, email: "dana@northwind.com" }],
          isFromUser: true,
          sentAt: at(5),
        }),
      ],
      ME,
    );
    const dana = people.find((p) => p.email === "dana@northwind.com");
    const tomas = people.find((p) => p.email === "tomas@northwind.com");
    expect(dana).toMatchObject({ lastSeenAt: at(5), emailsFromUser: 2 });
    expect(tomas).toMatchObject({ lastSeenAt: at(3), emailsFromUser: 1 });
  });

  it("prefers the name from the person's own From header", () => {
    const people = threadPeople(
      [
        msg({
          from: { name: null, email: ME },
          to: [{ name: "dana (vendas)", email: "dana@northwind.com" }],
          isFromUser: true,
        }),
        msg({ from: { name: "Dana Reyes", email: "dana@northwind.com" }, sentAt: at(2) }),
        msg({
          from: { name: null, email: ME },
          to: [{ name: "Dana R.", email: "dana@northwind.com" }],
          isFromUser: true,
          sentAt: at(3),
        }),
      ],
      ME,
    );
    expect(people[0].name).toBe("Dana Reyes");
  });
});
