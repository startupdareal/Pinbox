import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StatsData } from "@/server/queries/stats";
import { expectNoAxeViolations } from "../../../tests/axe";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { StatsScreen } = await import("./StatsScreen");

afterEach(() => {
  push.mockReset();
  window.history.replaceState(null, "", "/stats");
});

const days = [
  "2026-12-05",
  "2026-12-06",
  "2026-12-07",
  "2026-12-08",
  "2026-12-09",
  "2026-12-10",
  "2026-12-11",
];

const zero = () => ({ WRONG_CATEGORY: 0, BAD_SUMMARY: 0, OUT_OF_PERIOD: 0 });

function rejections(): StatsData["rejections"] {
  return {
    total: 5,
    legacy: 1,
    postIts: 52,
    reasonCounts: { WRONG_CATEGORY: 2, BAD_SUMMARY: 2, OUT_OF_PERIOD: 1 },
    marks: 5,
    matrix: {
      NEEDS_REPLY: { WRONG_CATEGORY: 1, BAD_SUMMARY: 2, OUT_OF_PERIOD: 1 },
      NEEDS_ACTION: zero(),
      DEADLINE: { WRONG_CATEGORY: 1, BAD_SUMMARY: 0, OUT_OF_PERIOD: 0 },
      GOOD_TO_KNOW: zero(),
      AWAITING_REPLY: { WRONG_CATEGORY: 1, BAD_SUMMARY: 0, OUT_OF_PERIOD: 0 },
    },
    byCategory: {
      NEEDS_REPLY: { rejected: 4, postIts: 42 },
      NEEDS_ACTION: { rejected: 0, postIts: 0 },
      DEADLINE: { rejected: 1, postIts: 10 },
      GOOD_TO_KNOW: { rejected: 0, postIts: 0 },
      AWAITING_REPLY: { rejected: 1, postIts: 12 },
    },
    recent: [
      {
        id: "e1",
        at: "2026-12-11T17:30:00.000Z",
        category: "NEEDS_REPLY",
        reasons: ["WRONG_CATEGORY", "BAD_SUMMARY"],
        legacy: false,
        threadId: "t1",
        title: "Reunião com a Priya",
      },
      {
        id: "e2",
        at: "2026-12-07T12:00:00.000Z",
        category: "DEADLINE",
        reasons: ["OUT_OF_PERIOD"],
        legacy: false,
        threadId: null,
        title: null,
      },
      {
        id: "e3",
        at: "2026-12-10T12:00:00.000Z",
        category: "NEEDS_REPLY",
        reasons: [],
        legacy: true,
        threadId: "t3",
        title: "Boleto de dezembro",
      },
    ],
  };
}

function data(overrides: Partial<StatsData["overview"]> = {}): StatsData {
  return {
    timeZone: "America/Sao_Paulo",
    today: "2026-12-11",
    now: "2026-12-11T18:00:00.000Z",
    rejections: rejections(),
    overview: {
      range: { from: days[0], to: days[6], bucket: "day", days: 7 },
      // The design's sample week (PRD 0004 §4.3).
      ledger: {
        avoided: 198,
        triage: 94.2,
        total: 292.2,
        without: 304,
        with: 12,
        reduction: 1 - 12 / 304,
        pages: 115,
        ignored: 942,
        emails: 1006,
        noTimeData: 2,
        bySource: {
          SKIPPED: 94.2,
          NEEDS_REPLY: 90,
          NEEDS_ACTION: 50,
          DEADLINE: 30,
          GOOD_TO_KNOW: 28,
        },
        buckets: days.map((start, i) => ({
          start,
          minutes: [20, 35, 60, 41.2, 50, 46, 40][i],
        })),
      },
      coverage: {
        byCategory: {
          NEEDS_REPLY: { postIts: 18, resolved: 15 },
          NEEDS_ACTION: { postIts: 14, resolved: 11 },
          DEADLINE: { postIts: 9, resolved: 8 },
          GOOD_TO_KNOW: { postIts: 11, resolved: 6 },
        },
        shown: ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE", "GOOD_TO_KNOW"],
        postIts: 52,
        resolved: 40,
        dates: 12,
        awaiting: null,
      },
      closed: null,
      trust: {
        created: 55,
        rejected: 3,
        hitRate: 1 - 3 / 55,
        rescued: 1,
        ignoredSeen: 943,
        fewData: false,
      },
      model: "claude-sonnet-5-5",
      tokensIn: 1_412_000,
      tokensOut: 46_200,
      meanLatencyMs: 2400,
      rejected: 3,
      shouldBeOnBoard: 1,
      // The design's sample (PRD 0008 req. 28–29).
      suggestions: {
        accepted: 2,
        dismissed: 2,
        unanswered: 1,
        inUse: 1,
        shown: 5,
        answered: 4,
        acceptanceRate: 0.5,
        dismissedShare: 0.5,
        recent: [
          {
            id: "s1",
            day: "2026-12-11",
            name: "Renovação Northwind",
            reason: "Proposta para o Tomás e pedido do 1º tri: 3 post-its",
            answer: "ACCEPTED",
          },
          {
            id: "s2",
            day: "2026-12-11",
            name: "Nova identidade visual",
            reason: "Orçamento, NDA e prazos com a Fischer Design: 2 post-its",
            answer: "DISMISSED",
          },
          {
            id: "s3",
            day: "2026-12-11",
            name: "Financeiro e reembolsos",
            reason: "Faturas da Acme e reembolso de R$ 620: 2 post-its",
            answer: "UNANSWERED",
          },
        ],
      },
      ...overrides,
    },
  };
}

function renderStats(props: Partial<Parameters<typeof StatsScreen>[0]> = {}) {
  return render(<StatsScreen period="7" initialTab="visao-geral" data={data()} {...props} />);
}

describe("Stats page header (PRD 0002 req. 20–22; PRD 0004 req. 15)", () => {
  it("has the title, the subtitle and 7 dias chosen", () => {
    renderStats();
    expect(screen.getByRole("heading", { level: 1, name: "Stats for nerds" })).toBeInTheDocument();
    expect(
      screen.getByText("O que o Pinbox fez por você no período, e como a gente calcula."),
    ).toBeInTheDocument();
    const period = screen.getByRole("radiogroup", { name: "Período" });
    expect(within(period).getByRole("radio", { name: "7 dias" })).toBeChecked();
    expect(
      within(period)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["7 dias", "30 dias", "Desde o início"]);
  });

  it("puts a new period in the URL, keeping the tab", async () => {
    renderStats({ initialTab: "rejeitados" });
    await userEvent.click(screen.getByRole("radio", { name: "30 dias" }));
    expect(push).toHaveBeenCalledWith("/stats?periodo=30&aba=rejeitados", { scroll: false });
  });

  it("switches tabs with clicks and arrow keys, and writes the tab to the URL", async () => {
    renderStats();
    const overview = screen.getByRole("tab", { name: "Visão geral" });
    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Visão geral" })).toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "Rejeitados" }));
    expect(screen.getByRole("tab", { name: "Rejeitados" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(window.location.search).toBe("?aba=rejeitados");

    screen.getByRole("tab", { name: "Rejeitados" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(overview).toHaveFocus();
    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("");
  });

  it("has no axe violations", async () => {
    const { container } = renderStats();
    await expectNoAxeViolations(container);
  });
});

describe("Visão geral (req. 23–27)", () => {
  it("shows the four Time tiles in order, under a heading for screen readers (D84)", () => {
    renderStats();
    const time = screen.getByRole("region", { name: "Tempo de volta no período" });
    expect(screen.getByRole("heading", { name: "Tempo de volta no período" })).toHaveClass(
      "sr-only",
    );
    const tiles = [...time.querySelectorAll(":scope > div > div")].map((t) => t.textContent);
    expect(tiles).toEqual([
      "Tempo de volta4h 52min≈ 42 min por dia",
      "Leitura evitada3h 18min≈ 115 páginas que você não leu",
      "Ruído filtrado942e-mails que você não precisou abrir, de 1.006 lidos · 1h 34min de triagem",
      "Com e sem Pinbox96%menos tempo nos e-mails: 5h 04min sem Pinbox · 12 min com",
    ]);
    // The triage time is bold, so tile 2 + tile 3 = tile 1 can be checked (req. 16).
    expect(within(time).getByText("1h 34min de triagem").tagName).toBe("STRONG");
    expect(time).toHaveTextContent("2 post-its sem dados de tempo ficaram de fora.");
    expect(screen.queryByText("E-mails lidos pelo Pinbox")).not.toBeInTheDocument();
  });

  it("shows '—' when 'sem Pinbox' is under a minute, and hides the no-time-data note at 0", () => {
    const d = data();
    d.overview.ledger = { ...d.overview.ledger, reduction: null, without: 0.5, noTimeData: 0 };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    const time = screen.getByRole("region", { name: "Tempo de volta no período" });
    expect(time).toHaveTextContent("Com e sem Pinbox—Poucos e-mails para comparar");
    expect(time).not.toHaveTextContent("sem dados de tempo");
  });

  it("says one post-it without time data in the singular", () => {
    const d = data();
    d.overview.ledger = { ...d.overview.ledger, noTimeData: 1 };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    expect(screen.getByText("1 post-it sem dados de tempo ficou de fora.")).toBeInTheDocument();
  });

  it("adds the weeks for 'Desde o início'", () => {
    const d = data();
    d.overview.range = { from: "2026-11-02", to: "2026-12-11", bucket: "week", days: 40 };
    d.overview.ledger.buckets = [
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
    ].map((start) => ({ start, minutes: 40 }));
    render(<StatsScreen period="tudo" initialTab="visao-geral" data={d} />);
    expect(screen.getByText("≈ 7 min por dia em 6 semanas")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Minutos de volta por semana" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Semana de 02/11 · 40 min de volta" }),
    ).toBeInTheDocument();
  });

  it("has one named button per bar, and the axis rounds up to 30", () => {
    renderStats();
    const chart = screen.getByRole("region", { name: "Minutos de volta por dia" });
    const bars = within(chart).getAllByRole("button");
    expect(bars.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Sáb 05/12 · 20 min de volta",
      "Dom 06/12 · 35 min de volta",
      "Seg 07/12 · 60 min de volta",
      "Ter 08/12 · 41 min de volta",
      "Qua 09/12 · 50 min de volta",
      "Qui 10/12 · 46 min de volta",
      "Sex 11/12 · 40 min de volta",
    ]);
    expect(chart).toHaveTextContent("6030");
  });

  it("draws no bar on a day with no minutes (PRD 0004 req. 23)", () => {
    const d = data();
    d.overview.ledger.buckets = days.map((start, i) => ({ start, minutes: i === 2 ? 0 : 30 }));
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    const empty = screen.getByRole("button", { name: "Seg 07/12 · 0 min de volta" });
    expect(empty.firstElementChild).toHaveStyle({ height: "0%" });
  });

  it("turns a bar orange and shows its tooltip on hover and on focus", async () => {
    renderStats();
    const bar = screen.getByRole("button", { name: "Seg 07/12 · 60 min de volta" });
    await userEvent.hover(bar);
    expect(bar.firstElementChild).toHaveClass("bg-secondary");
    expect(bar.parentElement).toHaveTextContent("Seg 07/12 · 60 min de volta");
    await userEvent.unhover(bar);
    expect(bar.firstElementChild).toHaveClass("bg-black");

    act(() => bar.focus());
    expect(bar.firstElementChild).toHaveClass("bg-secondary");
  });

  it("labels every 5th day for 30 dias, always the last", () => {
    const d = data();
    const start = Date.parse("2026-11-12T00:00:00Z");
    d.overview.ledger.buckets = Array.from({ length: 30 }, (_, i) => ({
      start: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      minutes: 5,
    }));
    render(<StatsScreen period="30" initialTab="visao-geral" data={d} />);
    const chart = screen.getByRole("region", { name: "Minutos de volta por dia" });
    expect(chart).toHaveTextContent("16/1121/1126/1101/1206/1211/12");
  });

  it("names every slice in the pie's label, in the fixed order", () => {
    renderStats();
    expect(
      screen.getByRole("img", {
        name: "De onde vem o tempo de volta: Ignorados 32%, Precisa responder 31%, Precisa de ação 17%, Prazos 10%, Para saber 10%.",
      }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll("[data-slice]")).toHaveLength(5);
    expect(screen.getByText("94 min · 32%")).toBeInTheDocument();
  });

  it("fades the other slices when one is hovered", async () => {
    renderStats();
    const reply = document.querySelector('[data-slice="NEEDS_REPLY"]')!;
    await userEvent.hover(reply);
    expect(reply).toHaveAttribute("opacity", "1");
    expect(document.querySelector('[data-slice="SKIPPED"]')).toHaveAttribute("opacity", "0.3");
    expect(reply.querySelector("title")).toHaveTextContent("Precisa responder: 90 min · 31%");
  });

  it("says so when nothing was saved, instead of an empty pie", () => {
    const d = data();
    d.overview.ledger.bySource = {
      SKIPPED: 0,
      NEEDS_REPLY: 0,
      NEEDS_ACTION: 0,
      DEADLINE: 0,
      GOOD_TO_KNOW: 0,
    };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    expect(screen.getByText("Ainda não há tempo de volta neste período.")).toBeInTheDocument();
  });

  it("explains the calculation and shows what's under the hood", () => {
    renderStats();
    const how = screen.getByRole("region", { name: "Como a gente calcula" });
    // PRD 0004 req. 25: the formula, exactly, in the black box.
    expect(how.querySelector("pre")?.textContent).toBe(
      [
        "tempo_lido(texto) = caracteres(texto) ÷ 1.166 car/min",
        "",
        "tempo de volta  = leitura evitada + triagem",
        "",
        "leitura evitada = Σ post-its [ tempo_lido(novas)",
        "                               − tempo_lido(card) ]",
        "triagem         = e-mails ignorados × 6 s",
      ].join("\n"),
    );
    // Req. 26: the six items, in order.
    expect(
      within(how)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "1.166 caracteres por minuto: velocidade de leitura em português medida com os IReST (International Reading Speed Texts), textos padronizados para medir leitura em 17 idiomas.",
      "Novas: as mensagens do fio que ainda não tinham entrado em um post-it, contando caracteres com espaços, depois de tirar citações de respostas, assinaturas e HTML.",
      'Card: o que você lê no post-it: título, resumo e a linha "A fazer". Esse tempo é descontado. Se o card for maior que as mensagens novas, o post-it soma zero.',
      "Quando conta: cada e-mail conta no dia em que chegou. Post-its abertos e resolvidos contam; os que você rejeita saem do total. Ao clicar no ✓, o aviso mostra quanto aquele post-it economizou, mas esse tempo já estava no total.",
      "Ignorados: 6 segundos para olhar o assunto e decidir que não importa. Não contamos o texto inteiro, porque ninguém leria todas as newsletters. Tipos que você desligou em Configurações contam aqui.",
      'Quadros sugeridos: taxa de aceitação = aceitas ÷ (aceitas + "Agora não"). Sugestões que você viu e não respondeu ficam fora da taxa. Desfazer logo depois de criar conta como "Agora não".',
      "Com e sem Pinbox: sem, você leria as conversas e faria a triagem; com, você lê só os cards.",
    ]);
    const hood = screen.getByRole("region", { name: "Por baixo do capô" });
    const rows = within(hood)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}=${dt.nextElementSibling?.textContent}`);
    expect(rows).toEqual([
      "Modelo=claude-sonnet-5-5",
      "Tokens enviados=1,4 mi",
      "Tokens recebidos=46 mil",
      "Tempo médio por conversa=2,4 s",
    ]);
    // Req. 27: the feedback rows moved to "Acerto da triagem".
    expect(hood).not.toHaveTextContent("Rejeitados");
  });

  it("shows a dash without calls and says no model is connected", () => {
    render(
      <StatsScreen
        period="7"
        initialTab="visao-geral"
        data={data({ model: null, meanLatencyMs: null })}
      />,
    );
    const hood = screen.getByRole("region", { name: "Por baixo do capô" });
    expect(hood).toHaveTextContent("ModeloNenhum conectado");
    expect(hood).toHaveTextContent("Tempo médio por conversa—");
  });
});

describe("Visão geral: Coverage (PRD 0004 req. 17–18)", () => {
  it("shows one tile per category with its square, count and resolved", () => {
    renderStats();
    const coverage = screen.getByRole("region", { name: "O que não passou batido" });
    expect(coverage).toHaveTextContent(
      "O que o Pinbox achou no meio dos seus e-mails neste período.",
    );
    expect(
      within(coverage)
        .getAllByRole("listitem")
        .map((t) => t.textContent),
    ).toEqual([
      "Precisa responder18pessoas esperando sua resposta · 15 resolvidos",
      "Precisa de ação14tarefas e pedidos para você fazer · 11 resolvidos",
      "Prazos9datas que você poderia perder · 8 resolvidos",
      "Para saber11novidades que valem a pena · 6 resolvidos",
    ]);
    // The color square is decoration: the label says the category.
    const square = within(coverage).getAllByRole("listitem")[0].querySelector("[aria-hidden]");
    expect(square).toHaveClass("bg-chart-reply");
    expect(coverage).toHaveTextContent(
      "12 datas entraram na agenda · 40 de 52 post-its resolvidos",
    );
    expect(within(coverage).getByRole("link", { name: "agenda" })).toHaveAttribute(
      "href",
      "/agenda",
    );
  });

  it("hides a category switched off in Settings", () => {
    const d = data();
    d.overview.coverage = {
      ...d.overview.coverage,
      shown: ["NEEDS_REPLY", "NEEDS_ACTION", "DEADLINE"],
    };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    const coverage = screen.getByRole("region", { name: "O que não passou batido" });
    expect(within(coverage).getAllByRole("listitem")).toHaveLength(3);
    expect(coverage).not.toHaveTextContent("Para saber");
  });
});

describe("Visão geral: Trust (PRD 0004 req. 19–21)", () => {
  it("shows the hit rate and the rescued, with no low-data strip from 30 post-its", () => {
    renderStats();
    const trust = screen.getByRole("region", { name: "Acerto da triagem" });
    expect(trust).toHaveTextContent(
      "Quantas vezes você precisou corrigir o Pinbox, segundo o que você marcou.",
    );
    expect(trust).toHaveTextContent("Post-its certeiros94,5%3 de 55 rejeitados");
    expect(trust).toHaveTextContent(
      "Ignorados resgatados1de 943 ignorados você marcou como importante",
    );
    expect(trust).not.toHaveTextContent("Poucos dados ainda");
  });

  it("shows '—', never 100%, with no post-it created, and the low-data strip", () => {
    const d = data();
    d.overview.trust = {
      created: 0,
      rejected: 0,
      hitRate: null,
      rescued: 0,
      ignoredSeen: 0,
      fewData: true,
    };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    const trust = screen.getByRole("region", { name: "Acerto da triagem" });
    expect(trust).toHaveTextContent("Post-its certeiros—0 de 0 rejeitados");
    expect(trust).toHaveTextContent(
      "Poucos dados ainda: 0 post-its no período. Os números podem variar bastante até juntar mais respostas.",
    );
    expect(within(trust).getByText("Poucos dados ainda:").tagName).toBe("STRONG");
  });

  it("has no axe violations with '—', the low-data strip and a hidden category", async () => {
    const d = data();
    d.overview.ledger = { ...d.overview.ledger, reduction: null, noTimeData: 1 };
    d.overview.coverage = { ...d.overview.coverage, shown: ["NEEDS_REPLY", "DEADLINE"] };
    d.overview.trust = { ...d.overview.trust, created: 12, hitRate: 0.75, fewData: true };
    const { container } = render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    await expectNoAxeViolations(container);
  });

  it("'Ver onde a IA erra' opens Rejeitados, writes the tab to the URL and moves focus", async () => {
    renderStats();
    const button = screen.getByRole("button", { name: "Ver onde a IA erra" });
    expect(button).toHaveClass("min-h-11");
    await userEvent.click(button);
    const tab = screen.getByRole("tab", { name: "Rejeitados" });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(tab).toHaveFocus();
    expect(window.location.search).toBe("?aba=rejeitados");
  });

  it("reaches 'Ver onde a IA erra' with the keyboard", async () => {
    renderStats();
    const button = screen.getByRole("button", { name: "Ver onde a IA erra" });
    act(() => button.focus());
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("tab", { name: "Rejeitados" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("Visão geral: no emails read in the period (PRD 0004 req. 22)", () => {
  function emptyData() {
    const d = data();
    const zero = { SKIPPED: 0, NEEDS_REPLY: 0, NEEDS_ACTION: 0, DEADLINE: 0, GOOD_TO_KNOW: 0 };
    d.overview.ledger = {
      avoided: 0,
      triage: 0,
      total: 0,
      without: 0,
      with: 0,
      reduction: null,
      pages: 0,
      ignored: 0,
      emails: 0,
      noTimeData: 0,
      bySource: zero,
      buckets: days.map((start) => ({ start, minutes: 0 })),
    };
    d.overview.coverage = {
      ...d.overview.coverage,
      byCategory: {
        NEEDS_REPLY: { postIts: 0, resolved: 0 },
        NEEDS_ACTION: { postIts: 0, resolved: 0 },
        DEADLINE: { postIts: 0, resolved: 0 },
        GOOD_TO_KNOW: { postIts: 0, resolved: 0 },
      },
      postIts: 0,
      resolved: 0,
      dates: 0,
    };
    d.overview.trust = {
      created: 0,
      rejected: 0,
      hitRate: null,
      rescued: 0,
      ignoredSeen: 0,
      fewData: true,
    };
    return d;
  }

  it("says so, shows zeros and hides the chart and the pie", () => {
    render(<StatsScreen period="7" initialTab="visao-geral" data={emptyData()} />);
    expect(screen.getByText("Ainda não há e-mails lidos neste período.")).toBeInTheDocument();
    const time = screen.getByRole("region", { name: "Tempo de volta no período" });
    expect(time).toHaveTextContent("Tempo de volta0 min≈ 0 min por dia");
    expect(time).toHaveTextContent("Com e sem Pinbox—Poucos e-mails para comparar");
    expect(screen.getByRole("region", { name: "O que não passou batido" })).toHaveTextContent(
      "0 datas entraram na agenda · 0 de 0 post-its resolvidos",
    );
    expect(screen.queryByRole("region", { name: /Minutos/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /De onde vem/ })).not.toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <StatsScreen period="7" initialTab="visao-geral" data={emptyData()} />,
    );
    await expectNoAxeViolations(container);
  });
});

describe("Rejeitados (req. 36–39)", () => {
  function renderRejected(d = data()) {
    return render(<StatsScreen period="7" initialTab="rejeitados" data={d} />);
  }

  it("shows the intro and the four tiles", () => {
    renderRejected();
    expect(
      screen.getByText(/Post-its que você marcou com o polegar para baixo/),
    ).toBeInTheDocument();
    const tiles = screen.getByRole("region", { name: "Motivos" });
    expect(tiles).toHaveTextContent("Rejeitados59,6% dos post-its do período");
    expect(tiles).toHaveTextContent("Categorizado errado240% das rejeições");
    expect(tiles).toHaveTextContent("Resumo não estava bom240% das rejeições");
    expect(tiles).toHaveTextContent("Fora do período selecionado120% das rejeições");
  });

  it("draws the matrix as a table with shaded counts and rates", () => {
    renderRejected();
    const table = screen.getByRole("table", { name: "Onde a IA erra" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual([
      "Categoria",
      'Categorizado erradoou "Eu não esperava resposta"',
      "Resumo não estava bom",
      "Fora do período",
      "Taxa de rejeição",
    ]);
    const reply = within(table).getByRole("row", { name: /Precisa responder/ });
    const cells = reply.querySelectorAll("[data-cell]");
    expect([...cells].map((c) => c.textContent)).toEqual(["1", "2", "1"]);
    // The biggest cell is black at 0.9 with white text; an empty one is a dot on #F9F9F9.
    expect(cells[1]).toHaveStyle({ backgroundColor: "#191919" });
    expect(cells[1]).toHaveClass("text-white");
    expect(cells[0]).toHaveClass("text-black");
    expect(reply).toHaveTextContent("9,5% · 4 de 42");
    const action = within(table).getByRole("row", { name: /Precisa de ação/ });
    expect(action.querySelector("[data-cell]")).toHaveTextContent("·");
    expect(action.querySelector("[data-cell]")).toHaveClass("bg-gray-300");
    expect(action).toHaveTextContent("0,0% · 0 de 0");
  });

  it("adds the Aguardando row, divided by the cycles started (PRD 0005 req. 39)", () => {
    renderRejected();
    const table = screen.getByRole("table", { name: "Onde a IA erra" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual([
      "Precisa responder",
      "Precisa de ação",
      "Prazos",
      "Para saber",
      "Aguardando",
    ]);
    const awaiting = rows[4];
    expect([...awaiting.querySelectorAll("[data-cell]")].map((c) => c.textContent)).toEqual([
      "1",
      "·",
      "·",
    ]);
    expect(awaiting).toHaveTextContent("8,3% · 1 de 12");
    // The second line is regular 12 px under the reason's name.
    expect(screen.getByText('ou "Eu não esperava resposta"')).toHaveClass(
      "text-body-xss",
      "font-normal",
    );
  });

  it("warns with fewer than 10 rejections and counts the old ones in a footnote", () => {
    renderRejected();
    expect(
      screen.getByText(
        "5 rejeições no período. Os números podem variar bastante até juntar mais respostas.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("1 rejeição antiga sem motivo")).toBeInTheDocument();
  });

  it("hides the warning from 10 rejections on", () => {
    const d = data();
    d.rejections.total = 10;
    d.rejections.legacy = 0;
    renderRejected(d);
    expect(screen.queryByText(/Poucos dados ainda/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sem motivo/)).not.toBeInTheDocument();
  });

  it("lists the most recent with the title as row header linking to the conversation", () => {
    renderRejected();
    const table = screen.getByRole("table", { name: "Mais recentes" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      "Agora há poucoReunião com a PriyaPrecisa responderCategorizado erradoResumo não estava bom",
      "Seg 07/12Conversa removidaPrazosFora do período selecionado",
      "OntemBoleto de dezembroPrecisa responderSem motivo",
    ]);
    const header = within(rows[0]).getByRole("rowheader");
    expect(within(header).getByRole("link", { name: "Reunião com a Priya" })).toHaveAttribute(
      "href",
      "/conversa/t1",
    );
    expect(within(rows[1]).queryByRole("link")).not.toBeInTheDocument();
  });

  it("says so when nothing was rejected", () => {
    const d = data();
    d.rejections.recent = [];
    renderRejected(d);
    expect(screen.getByText("Nenhum post-it rejeitado neste período.")).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = renderRejected();
    await expectNoAxeViolations(container);
  });
});

describe("Visão geral: Aguardando resposta (PRD 0005 req. 35–36)", () => {
  const closed = {
    started: 11,
    answered: 8,
    nudgesMade: 17,
    nudgesWorked: 12,
    fewNudges: false,
    meanAnswerDays: 2.1,
  };
  function withAwaiting(overrides: Partial<StatsData["overview"]> = {}) {
    const d = data({ closed, ...overrides });
    d.overview.coverage = {
      ...d.overview.coverage,
      awaiting: { started: 11, answered: 8 },
      postIts: 52 + 11,
      resolved: 40 + 9,
    };
    return d;
  }

  it("adds the fifth tile with a black square, and counts the cycles in the line", () => {
    renderStats({ data: withAwaiting() });
    const coverage = screen.getByRole("region", { name: "O que não passou batido" });
    const tiles = within(coverage).getAllByRole("listitem");
    expect(tiles).toHaveLength(5);
    expect(tiles[4]).toHaveTextContent(
      "Aguardando resposta11de quem você esperava retorno · 8 já responderam",
    );
    expect(tiles[4].querySelector("[aria-hidden]")).toHaveClass("bg-black");
    expect(coverage).toHaveTextContent("49 de 63 post-its resolvidos");
    expect(coverage.querySelector("ul")).toHaveClass(
      "grid-cols-[repeat(auto-fit,minmax(180px,1fr))]",
    );
  });

  it("shows 'Conversas que você fechou' with the design's numbers, below Coverage", () => {
    renderStats({ data: withAwaiting() });
    const row = screen.getByRole("region", { name: "Conversas que você fechou" });
    expect(row).toHaveTextContent(
      "E-mails que você enviou e que esperavam retorno, neste período.",
    );
    expect(row).toHaveTextContent("Respostas recebidas8 de 11conversas que tiveram retorno");
    expect(row).toHaveTextContent(
      "Cobranças que funcionaram71%12 de 17 tiveram resposta em até 7 dias",
    );
    expect(row).toHaveTextContent("Tempo de resposta2,1 diasem média, para responderem você");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf("Conversas que você fechou")).toBe(
      headings.indexOf("O que não passou batido") + 1,
    );
  });

  it("shows '3 de 4' under 5 follow-ups, and '—' with no answers", () => {
    renderStats({
      data: withAwaiting({
        closed: {
          ...closed,
          nudgesMade: 4,
          nudgesWorked: 3,
          fewNudges: true,
          meanAnswerDays: null,
        },
      }),
    });
    const row = screen.getByRole("region", { name: "Conversas que você fechou" });
    expect(row).toHaveTextContent("Cobranças que funcionaram3 de 4tiveram resposta em até 7 dias");
    expect(row).toHaveTextContent("Tempo de resposta—em média");
  });

  it("hides both when the switch is off", () => {
    renderStats();
    expect(screen.queryByText("Aguardando resposta")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Conversas que você fechou" }),
    ).not.toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = renderStats({ data: withAwaiting() });
    await expectNoAxeViolations(container);
  });
});

describe("Visão geral: Quadros sugeridos pela IA (PRD 0008 req. 26–31)", () => {
  const section = () => screen.getByRole("region", { name: "Quadros sugeridos pela IA" });

  it("comes right after Acerto da triagem, with the subtitle", () => {
    renderStats();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf("Quadros sugeridos pela IA")).toBe(
      headings.indexOf("Acerto da triagem") + 1,
    );
    expect(section()).toHaveTextContent(
      'Quantas sugestões de "Sugerir quadros" você aceitou e quantas dispensou com "Agora não".',
    );
  });

  it("shows the four tiles with the design's numbers", () => {
    renderStats();
    const tiles = [...section().querySelectorAll(".grid > div")].map((t) =>
      [...t.children].map((c) => c.textContent).join(" | "),
    );
    expect(tiles).toEqual([
      "Taxa de aceitação | 50,0% | 2 de 4 respondidas viraram quadro",
      "Dispensadas (Agora não) | 2 | 50,0% das respondidas",
      "Sem resposta | 1 | de 5 sugeridas no período, fora da taxa",
      "Ainda em uso | 1 | dos 2 quadros aceitos, abertos nos últimos 7 dias",
    ]);
  });

  it("shows '—' for the rates with nothing answered", () => {
    const base = data().overview.suggestions;
    renderStats({
      data: data({
        suggestions: {
          ...base,
          accepted: 0,
          dismissed: 0,
          unanswered: 3,
          inUse: 0,
          shown: 3,
          answered: 0,
          acceptanceRate: null,
          dismissedShare: null,
        },
      }),
    });
    expect(section()).toHaveTextContent("Taxa de aceitação—0 de 0 respondidas viraram quadro");
    expect(section()).toHaveTextContent("Dispensadas (Agora não)0— das respondidas");
  });

  it("lists the latest with the name as row header and the answer chips", () => {
    renderStats();
    const table = within(section()).getByRole("table", { name: "Sugestões mais recentes" });
    // Wider than the page on small screens: the keyboard can reach the scroll box.
    expect(
      within(section()).getByRole("region", { name: "Sugestões mais recentes" }),
    ).toHaveAttribute("tabindex", "0");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["Quando", "Quadro sugerido", "Por que a IA sugeriu", "Sua resposta"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      [
        "11/12",
        "Renovação Northwind",
        "Proposta para o Tomás e pedido do 1º tri: 3 post-its",
        "Aceita",
      ],
      [
        "11/12",
        "Nova identidade visual",
        "Orçamento, NDA e prazos com a Fischer Design: 2 post-its",
        "Agora não",
      ],
      [
        "11/12",
        "Financeiro e reembolsos",
        "Faturas da Acme e reembolso de R$ 620: 2 post-its",
        "Sem resposta",
      ],
    ]);
    expect(within(rows[0]).getByRole("rowheader")).toHaveTextContent("Renovação Northwind");
    // D215: lime, white with a black border, light gray.
    expect(within(rows[0]).getByText("Aceita")).toHaveClass("bg-primary");
    expect(within(rows[1]).getByText("Agora não")).toHaveClass("border-black", "bg-white");
    expect(within(rows[2]).getByText("Sem resposta")).toHaveClass("bg-gray-400");
  });

  it("says so, with a link to suggest, when no suggestion was ever shown", () => {
    renderStats({
      data: data({
        suggestions: {
          accepted: 0,
          dismissed: 0,
          unanswered: 0,
          inUse: 0,
          shown: 0,
          answered: 0,
          acceptanceRate: null,
          dismissedShare: null,
          recent: [],
        },
      }),
    });
    expect(section()).toHaveTextContent("Você ainda não pediu sugestões de quadros. Sugerir agora");
    expect(within(section()).getByRole("link", { name: "Sugerir agora" })).toHaveAttribute(
      "href",
      "/quadro?sugerir=1",
    );
    expect(within(section()).queryByRole("table")).toBeNull();
    expect(within(section()).queryByText("Taxa de aceitação")).toBeNull();
  });

  it("has no axe violations", async () => {
    const { container } = renderStats();
    await expectNoAxeViolations(container);
  });
});
