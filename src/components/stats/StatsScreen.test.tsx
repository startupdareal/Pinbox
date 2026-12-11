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

function data(overrides: Partial<StatsData["overview"]> = {}): StatsData {
  return {
    timeZone: "America/Sao_Paulo",
    today: "2026-12-11",
    overview: {
      range: { from: days[0], to: days[6], bucket: "day", days: 7 },
      timeSaved: {
        totalMinutes: 292,
        bySource: { TRIAGE: 94, NEEDS_REPLY: 90, NEEDS_ACTION: 50, DEADLINE: 30, GOOD_TO_KNOW: 28 },
        buckets: days.map((start, i) => ({ start, minutes: [20, 35, 60, 41, 50, 46, 40][i] })),
        postIts: 52,
        skipped: 942,
        charsNotRead: 231_400,
      },
      model: "claude-sonnet-5-5",
      tokensIn: 1_412_000,
      tokensOut: 46_200,
      meanLatencyMs: 2400,
      rejected: 3,
      shouldBeOnBoard: 1,
      ...overrides,
    },
  };
}

function renderStats(props: Partial<Parameters<typeof StatsScreen>[0]> = {}) {
  return render(<StatsScreen period="7" initialTab="visao-geral" data={data()} {...props} />);
}

describe("Stats page header (PRD 0002 req. 20–22)", () => {
  it("has the title, the subtitle and 7 dias chosen", () => {
    renderStats();
    expect(screen.getByRole("heading", { level: 1, name: "Stats for nerds" })).toBeInTheDocument();
    expect(
      screen.getByText("Quanto tempo o Pinbox economizou para você, e como a gente calcula isso."),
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
  it("shows the four tiles", () => {
    renderStats();
    const tiles = screen.getByRole("region", { name: "Resumo do período" });
    expect(tiles).toHaveTextContent("Tempo economizado4h 52min≈ 42 min por dia");
    expect(tiles).toHaveTextContent("E-mails lidos pelo Pinbox994942 foram para Ignorados");
    expect(tiles).toHaveTextContent("Viraram post-it525,2% dos e-mails");
    expect(tiles).toHaveTextContent("Caracteres que você não leu231 miltrocados por cards curtos");
  });

  it("adds the weeks for 'Desde o início'", () => {
    const d = data();
    d.overview.range = { from: "2026-11-02", to: "2026-12-11", bucket: "week", days: 40 };
    d.overview.timeSaved.buckets = [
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
      screen.getByRole("heading", { name: "Minutos economizados por semana" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Semana de 02/11 · 40 min" })).toBeInTheDocument();
  });

  it("has one named button per bar, and the axis rounds up to 30", () => {
    renderStats();
    const chart = screen.getByRole("region", { name: "Minutos economizados por dia" });
    const bars = within(chart).getAllByRole("button");
    expect(bars.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Sáb 05/12 · 20 min",
      "Dom 06/12 · 35 min",
      "Seg 07/12 · 60 min",
      "Ter 08/12 · 41 min",
      "Qua 09/12 · 50 min",
      "Qui 10/12 · 46 min",
      "Sex 11/12 · 40 min",
    ]);
    expect(chart).toHaveTextContent("6030");
  });

  it("turns a bar orange and shows its tooltip on hover and on focus", async () => {
    renderStats();
    const bar = screen.getByRole("button", { name: "Seg 07/12 · 60 min" });
    await userEvent.hover(bar);
    expect(bar.firstElementChild).toHaveClass("bg-secondary");
    expect(bar.parentElement).toHaveTextContent("Seg 07/12 · 60 min");
    await userEvent.unhover(bar);
    expect(bar.firstElementChild).toHaveClass("bg-black");

    act(() => bar.focus());
    expect(bar.firstElementChild).toHaveClass("bg-secondary");
  });

  it("labels every 5th day for 30 dias, always the last", () => {
    const d = data();
    const start = Date.parse("2026-11-12T00:00:00Z");
    d.overview.timeSaved.buckets = Array.from({ length: 30 }, (_, i) => ({
      start: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      minutes: 5,
    }));
    render(<StatsScreen period="30" initialTab="visao-geral" data={d} />);
    const chart = screen.getByRole("region", { name: "Minutos economizados por dia" });
    expect(chart).toHaveTextContent("16/1121/1126/1101/1206/1211/12");
  });

  it("names every slice in the pie's label, in the fixed order", () => {
    renderStats();
    expect(
      screen.getByRole("img", {
        name: "De onde vem a economia: Ignorados (triagem de 6 s) 32%, Precisa responder 31%, Precisa de ação 17%, Prazos 10%, Para saber 10%.",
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
    expect(document.querySelector('[data-slice="TRIAGE"]')).toHaveAttribute("opacity", "0.3");
    expect(reply.querySelector("title")).toHaveTextContent("Precisa responder: 90 min · 31%");
  });

  it("says so when nothing was saved, instead of an empty pie", () => {
    const d = data();
    d.overview.timeSaved.bySource = {
      TRIAGE: 0,
      NEEDS_REPLY: 0,
      NEEDS_ACTION: 0,
      DEADLINE: 0,
      GOOD_TO_KNOW: 0,
    };
    render(<StatsScreen period="7" initialTab="visao-geral" data={d} />);
    expect(screen.getByText("Ainda não há tempo economizado neste período.")).toBeInTheDocument();
  });

  it("explains the calculation and shows what's under the hood", () => {
    renderStats();
    const how = screen.getByRole("region", { name: "Como a gente calcula" });
    expect(how).toHaveTextContent("caracteres(texto) ÷ 1.166 car/min");
    expect(how).toHaveTextContent("1.166 caracteres por minuto:");
    const hood = screen.getByRole("region", { name: "Por baixo do capô" });
    const rows = within(hood)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}=${dt.nextElementSibling?.textContent}`);
    expect(rows).toEqual([
      "Modelo=claude-sonnet-5-5",
      "Tokens enviados=1,4 mi",
      "Tokens recebidos=46 mil",
      "Tempo médio por conversa=2,4 s",
      "Rejeitados (polegar para baixo)=3 (5,8%)",
      'Marcados "Deveria estar no quadro"=1 (1,9%)',
    ]);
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
