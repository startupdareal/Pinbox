import { describe, expect, it } from "vitest";
import {
  awaitingReasons,
  awaitingTag,
  conversationSentLine,
  nudgeCountLine,
  nudgedOffChannel,
  recipientLine,
  resolvedAwaitingTag,
  sentLine,
} from "./awaiting-copy";

const TZ = "America/Sao_Paulo";
const NOW = new Date("2026-12-10T15:00:00Z"); // Thursday 10 Dec, 12:00 in São Paulo

describe("awaitingTag (PRD 0005 req. 11)", () => {
  it("names each state; Hora de cobrar counts calendar days since the last send", () => {
    expect(awaitingTag("WAITING", NOW, NOW, TZ)).toBe("Aguardando");
    expect(awaitingTag("UNDELIVERED", NOW, NOW, TZ)).toBe("Não foi entregue");
    expect(awaitingTag("DUE", new Date("2026-12-04T13:00:00Z"), NOW, TZ)).toBe(
      "Sem resposta há 6 dias",
    );
    expect(awaitingTag("DUE", new Date("2026-12-09T13:00:00Z"), NOW, TZ)).toBe(
      "Sem resposta há 1 dia",
    );
  });

  it("reads the Resolvidos tags from the outcome", () => {
    expect(resolvedAwaitingTag("CLOSED_BY_USER")).toBe("Encerrado por você");
    expect(resolvedAwaitingTag("NO_ANSWER")).toBe("Sem resposta");
    expect(resolvedAwaitingTag("ANSWERED")).toBe("Respondido");
  });
});

describe("sentLine (req. 25, D114)", () => {
  it("says hoje, ontem or the date, in the user's zone", () => {
    expect(sentLine(new Date("2026-12-10T11:00:00Z"), null, NOW, TZ)).toBe("Enviado hoje");
    // 01:00 UTC on the 10th is still the 9th in São Paulo.
    expect(sentLine(new Date("2026-12-10T01:00:00Z"), null, NOW, TZ)).toBe("Enviado ontem");
    expect(sentLine(new Date("2026-12-03T13:00:00Z"), null, NOW, TZ)).toBe("Enviado em 03/12");
  });

  it("says Cobrado after a follow-up", () => {
    const sent = new Date("2026-12-03T13:00:00Z");
    expect(sentLine(sent, new Date("2026-12-09T13:00:00Z"), NOW, TZ)).toBe("Cobrado ontem");
  });
});

describe("the footer (req. 25)", () => {
  it("names the recipient and company", () => {
    expect(
      recipientLine({ name: "Tomás Ibarra", email: "t@n.example", company: "Northwind" }),
    ).toBe("Para Tomás Ibarra · Northwind");
    expect(recipientLine({ name: null, email: "t@n.example", company: null })).toBe(
      "Para t@n.example",
    );
  });

  it("adds the follow-ups to the thread size", () => {
    expect(nudgeCountLine(1, 0, 0)).toBe("1 e-mail");
    expect(nudgeCountLine(3, 1, 0)).toBe("3 e-mails na conversa · cobrado 1 vez");
    expect(nudgeCountLine(3, 1, 1)).toBe(
      "3 e-mails na conversa · cobrado 2 vezes (fora do e-mail)",
    );
  });

  it("says when the next reminder comes", () => {
    expect(nudgedOffChannel(3)).toBe("Prazo reiniciado. A gente avisa de novo em 3 dias úteis.");
  });
});

describe("the conversation page (req. 31, D118)", () => {
  const sentAt = new Date("2026-12-03T13:00:00Z");
  const base = { sentAt, nudgesInThread: 0, nudgesOffChannel: 0 };

  it("says when it was sent, how long without a reply and the follow-ups", () => {
    expect(conversationSentLine({ ...base, state: "DUE" }, NOW, TZ)).toBe(
      "Você enviou em 03/12 · sem resposta há 7 dias",
    );
    expect(
      conversationSentLine(
        { ...base, state: "WAITING", nudgesInThread: 1, nudgesOffChannel: 1 },
        NOW,
        TZ,
      ),
    ).toBe("Você enviou em 03/12 · sem resposta há 7 dias · cobrado 2 vezes (fora do e-mail)");
    expect(conversationSentLine({ ...base, state: "UNDELIVERED" }, NOW, TZ)).toBe(
      "Você enviou em 03/12 · não foi entregue",
    );
    expect(conversationSentLine({ ...base, state: null }, NOW, TZ)).toBe("Você enviou em 03/12");
  });

  it("gives the reasons from rules", () => {
    expect(awaitingReasons({ state: "WAITING", autoReplyAt: null }, 3, NOW, TZ)).toEqual([
      "Você fez uma pergunta direta e ninguém respondeu",
    ]);
    expect(
      awaitingReasons({ state: "DUE", autoReplyAt: new Date("2026-12-04T13:00:00Z") }, 3, NOW, TZ),
    ).toEqual([
      "Você fez uma pergunta direta e ninguém respondeu",
      "Já passou o prazo de espera de 3 dias úteis",
      "Resposta automática em 04/12",
    ]);
    expect(awaitingReasons({ state: "UNDELIVERED", autoReplyAt: null }, 3, NOW, TZ)).toContain(
      "O e-mail não foi entregue",
    );
  });
});
