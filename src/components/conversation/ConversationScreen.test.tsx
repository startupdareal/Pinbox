import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ConversationData } from "@/server/queries/conversation";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ConversationScreen } from "./ConversationScreen";

const NOW = "2026-12-10T15:00:00.000Z";
const full: ConversationData = {
  threadId: "0193a1b2-0000-7000-8000-000000000001",
  category: "NEEDS_REPLY",
  actionKind: null,
  title: "A Northwind quer um sim para a renovação",
  summary: "A Northwind ofereceu 3 licenças extras pelo preço deste ano.",
  task: null,
  dueDate: "2026-12-12",
  failed: false,
  messageCount: 5,
  firstMessageAt: "2026-12-02T12:00:00.000Z",
  lastMessageAt: "2026-12-10T13:00:00.000Z",
  people: [
    { name: "Dana Reyes", email: "dana@northwind.com", company: "Northwind" },
    { name: "Tomás Ibarra", email: "tomas@northwind.com", company: null },
  ],
  userReplies: 1,
  waitingOnYou: [
    { text: "Confirmar o upgrade de 3 licenças", askedOn: "2026-12-08" },
    { text: "Enviar um novo contato de cobrança", askedOn: null },
  ],
  keyDates: [
    { date: "2026-12-12", label: "Fim do preço atual" },
    { date: "2027-01-01", label: "Começa o novo contrato" },
  ],
  timeline: [
    { from: "Dana Reyes", date: "2026-12-02", gist: "Abriu a renovação.", fromUser: false },
    { from: "Alberto", date: "2026-12-03", gist: "Disse que ia confirmar.", fromUser: true },
  ],
  whyFlagged: ["Uma pergunta direta para você"],
  gmailUrl: "https://mail.google.com/mail/u/0/#all/18c1abc",
  awaiting: null,
};

function show(change: Partial<ConversationData> = {}) {
  return render(
    <ConversationScreen
      conversation={{ ...full, ...change }}
      timeZone="America/Sao_Paulo"
      now={NOW}
    />,
  );
}

const section = (name: string) => screen.queryByRole("region", { name });

describe("ConversationScreen, main column (PRD req. 32, 33)", () => {
  it("shows the tag, title and details line", async () => {
    const { container } = show();
    expect(screen.getByRole("heading", { level: 1, name: full.title })).toBeInTheDocument();
    expect(screen.getByText("Precisa responder")).toBeInTheDocument();
    // People: the two others plus the user.
    expect(
      screen.getByText("5 e-mails · 3 pessoas · 2 a 10 de dez · última mensagem há 2 h"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Voltar ao quadro/ })).toHaveAttribute(
      "href",
      "/quadro",
    );
    await expectNoAxeViolations(container);
  });

  it("shows the summary in 'Em resumo'", () => {
    show();
    expect(within(section("Em resumo")!).getByText(full.summary)).toBeInTheDocument();
  });

  it("lists what the user was asked, with the date when known", () => {
    show();
    const items = within(section("Esperando por você")!).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Confirmar o upgrade de 3 licençasPedido em 08/12.",
      "Enviar um novo contato de cobrança",
    ]);
  });

  it("lists the key dates", () => {
    show();
    const dates = within(section("Datas importantes")!);
    expect(dates.getAllByRole("term").map((dt) => dt.textContent)).toEqual(["12/12", "01/01"]);
    expect(dates.getAllByRole("definition").map((dd) => dd.textContent)).toEqual([
      "Fim do preço atual",
      "Começa o novo contrato",
    ]);
  });

  it("tells the conversation oldest first, with the user's lines as Você", () => {
    show();
    const lines = within(section("Como a conversa foi")!).getAllByRole("listitem");
    expect(lines.map((li) => li.textContent)).toEqual([
      "DRDana Reyes · 02/12Abriu a renovação.",
      "VCVocê · 03/12Disse que ia confirmar.",
    ]);
  });

  it("hides sections with no data (PRD req. 35)", () => {
    show({ waitingOnYou: [], keyDates: [], timeline: [] });
    expect(section("Em resumo")).toBeInTheDocument();
    expect(section("Esperando por você")).toBeNull();
    expect(section("Datas importantes")).toBeNull();
    expect(section("Como a conversa foi")).toBeNull();
  });

  it("shows the deadline and action tags, and the task", () => {
    const { unmount } = show({ category: "DEADLINE" });
    expect(screen.getByText("Prazo 12/12")).toBeInTheDocument();
    unmount();
    show({ category: "NEEDS_ACTION", actionKind: "SIGN", task: "assinar o contrato" });
    expect(screen.getByText("Assinar")).toBeInTheDocument();
    expect(screen.getByText("A fazer:").parentElement).toHaveTextContent(
      "A fazer: assinar o contrato",
    );
  });

  it("shows the fallback note when the analysis failed", () => {
    show({ failed: true, waitingOnYou: [], keyDates: [], timeline: [], whyFlagged: [] });
    expect(screen.getByRole("heading", { name: "Não foi possível resumir" })).toBeInTheDocument();
    expect(section("Em resumo")).toBeNull();
  });

  it("goes back to the skipped list from a skipped thread", () => {
    show({ category: "SKIPPED" });
    expect(screen.getByRole("link", { name: /Voltar aos ignorados/ })).toHaveAttribute(
      "href",
      "/quadro/ignorados",
    );
  });

  it("renders the side column it's given", () => {
    render(
      <ConversationScreen
        conversation={full}
        timeZone="America/Sao_Paulo"
        now={NOW}
        aside={<p>lado</p>}
      />,
    );
    expect(screen.getByRole("complementary")).toHaveTextContent("lado");
  });
});

describe("ConversationScreen, Aguardando resposta (PRD 0005 req. 31, D118)", () => {
  const awaiting: NonNullable<ConversationData["awaiting"]> = {
    noteId: "0193a1b2-0000-7000-8000-0000000000aa",
    state: "DUE",
    outcome: "OPEN",
    sentAt: "2026-12-03T13:00:00.000Z",
    lastNudgeAt: null,
    dueAt: "2026-12-08T13:00:00.000Z",
    bouncedAt: null,
    autoReplyAt: null,
    waitFor: "aprovação da proposta",
    recipient: { name: "Tomás Ibarra", email: "tomas@northwind.com", company: "Northwind" },
    nudgesInThread: 0,
    nudgesOffChannel: 0,
    gmailUrl: "https://mail.google.com/mail/u/0/#all/18c1abc",
  };
  const showAwaiting = (change: Partial<typeof awaiting> = {}) =>
    render(
      <ConversationScreen
        conversation={{
          ...full,
          category: "AWAITING_REPLY",
          waitingOnYou: [],
          awaiting: { ...awaiting, ...change },
        }}
        timeZone="America/Sao_Paulo"
        now={NOW}
        nudge={<button type="button">Cobrar</button>}
      />,
    );

  it("shows the state tag, the dashed box with Cobrar, and O que você pediu", async () => {
    const { container } = showAwaiting();
    expect(screen.getByText("Sem resposta há 7 dias")).toBeInTheDocument();
    expect(screen.getByText("Você enviou em 03/12 · sem resposta há 7 dias")).toBeInTheDocument();
    expect(screen.getByText("Aguardando: aprovação da proposta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cobrar" })).toBeInTheDocument();
    const asked = section("O que você pediu");
    expect(asked).not.toBeNull();
    expect(within(asked!).getByText("Aprovação da proposta")).toBeInTheDocument();
    expect(within(asked!).getByText("Você pediu em 03/12.")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("has no Cobrar once bounced or closed", () => {
    const { unmount } = showAwaiting({ state: "UNDELIVERED", outcome: "BOUNCED" });
    expect(screen.getByText("Não foi entregue")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
    unmount();
    showAwaiting({ state: null, outcome: "ANSWERED" });
    expect(screen.getByText("Respondido")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
  });
});
