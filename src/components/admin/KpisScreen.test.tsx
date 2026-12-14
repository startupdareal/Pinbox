import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminMetrics } from "@/server/admin/metrics";
import { expectNoAxeViolations } from "../../../tests/axe";

const push = vi.fn();
let pathname = "/admin";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => pathname }));

const { KpisScreen } = await import("./KpisScreen");
const { AdminShell } = await import("./AdminShell");
const { cellTextColor } = await import("./CohortTable");
const { sparkPoints } = await import("./NorthStar");

afterEach(() => push.mockReset());

const cells = (shares: (number | null)[]) =>
  shares.map((share) =>
    share === null ? { future: true as const } : { future: false as const, share },
  );

function metrics(overrides: Partial<AdminMetrics> = {}): AdminMetrics {
  return {
    computedAt: "2026-12-16T12:40:00.000Z",
    period: 30,
    northStar: {
      thisWeek: 29,
      lastWeek: 26,
      change: 3,
      shareOfActives: 0.6,
      weeks: [6, 8, 9, 11, 12, 14, 16, 18, 21, 23, 26, 29],
    },
    actives: { thisWeek: 48, change: 6, connected: 61 },
    acquisition: {
      visits: 1240,
      bars: [
        { step: "clicked", count: 96, rate: 96 / 1240 },
        { step: "granted", count: 41, rate: 41 / 96 },
        { step: "aiConnected", count: 23, rate: 23 / 41 },
        { step: "firstBoard", count: 20, rate: 20 / 23 },
      ],
      biggestDrop: "granted",
      signups: 41,
      minutesToFirstBoard: 14,
      refusals: 20,
      activation: { eligible: 20, activated: 12, rate: 0.6 },
    },
    retention: {
      cohorts: [
        {
          week: "2026-10-26",
          cohort: { hidden: false, value: { people: 14, cells: cells([0.86, 0.5, 0.18, null]) } },
        },
        { week: "2026-11-02", cohort: { hidden: true } },
      ],
      week4: 0.6,
      disconnected: 2,
      deleted: 1,
      needsReconnect: 3,
    },
    quality: {
      hitRate: 0.948,
      created: 700,
      rejected: 37,
      rescuedPerThousand: 1.3,
      analyses: 1000,
      failed: 8,
      failedRate: 0.008,
      reasons: [
        { reason: "WRONG_CATEGORY", count: 17, share: 17 / 37 },
        { reason: "BAD_SUMMARY", count: 12, share: 12 / 37 },
        { reason: "OUT_OF_PERIOD", count: 8, share: 8 / 37 },
      ],
      providers: [
        {
          provider: "ANTHROPIC",
          row: { hidden: false, value: { users: 27, failedRate: 0.004, hitRate: 0.956 } },
        },
        { provider: "OTHERS", row: { hidden: true } },
      ],
    },
    // The design's 30-day sample (PRD 0008 req. 34–35).
    suggestions: {
      tiles: {
        hidden: false,
        value: {
          shown: 860,
          accepted: 301,
          dismissed: 402,
          unanswered: 157,
          answered: 703,
          acceptanceRate: 301 / 703,
          dismissedShare: 402 / 703,
          usersShown: 52,
          usersAccepted: 37,
          acceptedOld: 120,
          inUseShare: 0.76,
        },
      },
      positions: [
        {
          position: 1,
          bar: { hidden: false, value: { accepted: 142, dismissed: 121, rate: 142 / 263 } },
        },
        {
          position: 2,
          bar: { hidden: false, value: { accepted: 98, dismissed: 134, rate: 98 / 232 } },
        },
        { position: 3, bar: { hidden: true } },
      ],
    },
    value: {
      minutesPerUserWeek: 155,
      answeredRate: 0.72,
      started: 50,
      answered: 36,
      meanAnswerDays: 2.1,
    },
    operations: {
      grants: 78,
      syncDelay: { medianMinutes: 1.8, p95Minutes: 6.4 },
      queued: 3,
      failedJobs: 2,
      gmailErrorRate: 0.003,
      gmailQuotaUsed: 0.04,
      tokensPerActiveUser: 41_000,
      analysisMedianMs: 3_200,
    },
    ...overrides,
  };
}

describe("KpisScreen (PRD 0006 §4.4)", () => {
  it("shows the header, the North Star and the four tiles", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    expect(screen.getByRole("heading", { level: 1, name: "Indicadores" })).toBeInTheDocument();
    expect(screen.getByText("Atualizado às 09:40")).toBeInTheDocument();
    expect(screen.getByText("29 pessoas")).toBeInTheDocument();
    expect(screen.getByText("+3 em relação à semana passada · 60% dos ativos")).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Pessoas que fecharam um loop por semana, de 6 para 29 em 12 semanas",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("de 61 contas conectadas · +6")).toBeInTheDocument();
    expect(screen.getByText("permitiram o Gmail em 30 dias")).toBeInTheDocument();
    expect(screen.getByText("12 de 20 resolveram um post-it")).toBeInTheDocument();
  });

  it("changes the period in the URL", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    expect(push).toHaveBeenCalledWith("/admin?periodo=7", { scroll: false });
  });

  it("underlines the worst funnel step and names the biggest drop", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    expect(screen.getByText("7,7% das visitas")).toBeInTheDocument();
    expect(screen.getByText("42,7% do passo anterior")).toHaveClass("decoration-secondary");
    expect(
      screen.getByText(
        /de “Clicaram em Continuar com o Google” para “Permitiram o Gmail”, só 42,7% passam/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Permitiram o Gmail: 41 pessoas")).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("hides small cohorts and marks unfinished weeks", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    const table = screen.getByRole("table", { name: "Ativos depois de N semanas" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]).getByRole("rowheader")).toHaveTextContent("Semana de 26/10");
    expect(within(rows[1]).getByText("86%")).toHaveStyle({ color: "#FFFFFF" });
    expect(within(rows[1]).getByText("18%")).toHaveStyle({ color: "#000000" });
    expect(within(rows[1]).getByLabelText("Ainda não chegou na semana 8")).toHaveTextContent("·");
    expect(within(rows[2]).getByText("menos de 10")).toBeInTheDocument();
    expect(within(rows[2]).getAllByLabelText("Turma com menos de 10 pessoas")).toHaveLength(4);
  });

  it("adds the testing-mode note to the reconnect tile", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting />);
    expect(screen.getByText(/as autorizações vencem a cada 7 dias/)).toBeInTheDocument();
  });

  it("hides the pooled providers under 10", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    const table = screen.getByRole("table", { name: "Por provedor de IA" });
    expect(within(table).getByText("Anthropic (Claude)")).toBeInTheDocument();
    const others = within(table).getByText("Outros (menos de 10 usuários)").closest("tr")!;
    expect(within(others).getAllByText("oculto")).toHaveLength(3);
  });

  it("shows the cap meter, orange from 80, and hides it when the cap is 0", () => {
    const { rerender } = render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    const meter = screen.getByRole("meter", { name: "Autorizações: 78 de 100" });
    expect(meter).toHaveAttribute("aria-valuenow", "78");
    expect(meter.firstElementChild).toHaveClass("bg-black");
    rerender(
      <KpisScreen
        metrics={metrics({ operations: { ...metrics().operations, grants: 80 } })}
        cap={100}
        oauthTesting={false}
      />,
    );
    expect(screen.getByRole("meter").firstElementChild).toHaveClass("bg-secondary");
    rerender(<KpisScreen metrics={metrics()} cap={0} oauthTesting={false} />);
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("shows the operations tiles and the footer", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    expect(screen.getByText("mediana · 6,4 min no pior 5%")).toBeInTheDocument();
    expect(screen.getByText("das chamadas · 4% da cota usada")).toBeInTheDocument();
    expect(screen.getByText("41 mil")).toBeInTheDocument();
    expect(screen.getByText("3,2 s")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Usuários" })).toHaveAttribute(
      "href",
      "/admin/usuarios",
    );
  });

  it("shows '—' where there is no data", () => {
    const empty = metrics({
      value: {
        minutesPerUserWeek: null,
        answeredRate: null,
        started: 0,
        answered: 0,
        meanAnswerDays: null,
      },
      operations: { ...metrics().operations, queued: null, syncDelay: null },
    });
    render(<KpisScreen metrics={empty} cap={100} oauthTesting={false} />);
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText("nenhuma mensagem nas últimas 24 h")).toBeInTheDocument();
  });

  it("puts no email or ID in the HTML (req. 9)", () => {
    const { container } = render(<KpisScreen metrics={metrics()} cap={100} oauthTesting />);
    const html = container.innerHTML;
    expect(html).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    // No link from a number to people (req. 11): the only link is the footer's.
    expect(container.querySelectorAll("a")).toHaveLength(1);
  });

  it("has no axe violations", async () => {
    const { container } = render(<KpisScreen metrics={metrics()} cap={100} oauthTesting />);
    await expectNoAxeViolations(container);
  });
});

describe("AdminShell (req. 4)", () => {
  it("marks the current link, names the staff member and says access is logged", async () => {
    pathname = "/admin/usuarios";
    const { container } = render(<AdminShell staffName="Ana Martins">conteúdo</AdminShell>);
    expect(screen.getByRole("link", { name: "Usuários" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Indicadores" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Voltar ao app" })).toHaveAttribute("href", "/quadro");
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Ana Martins")).toBeInTheDocument();
    expect(screen.getByText("Seu acesso a esta área fica registrado.")).toBeInTheDocument();
    await expectNoAxeViolations(container);
    pathname = "/admin";
  });
});

describe("chart helpers", () => {
  it("picks the cell text with more contrast (D141)", () => {
    // 50% black: black text is 5.3:1, white 4.0:1. White wins from about 62%.
    expect(cellTextColor(0.5)).toBe("#000000");
    expect(cellTextColor(0.65)).toBe("#FFFFFF");
    expect(cellTextColor(0.1)).toBe("#000000");
    expect(cellTextColor(0.9)).toBe("#FFFFFF");
  });

  it("draws the sparkline inside the box, the highest week at the top", () => {
    const points = sparkPoints([0, 5, 10]);
    expect(points[0]).toEqual([6, 82]);
    expect(points[2]).toEqual([254, 6]);
  });
});

describe("Quadros sugeridos pela IA (PRD 0008 req. 33–36)", () => {
  const block = () => screen.getByRole("region", { name: "Quadros sugeridos pela IA" });
  const tiles = () =>
    [...block().querySelectorAll(".grid > div")].map((t) =>
      [...t.children].map((c) => visibleText(c)).join(" | "),
    );
  /** The text without the closed tooltips. */
  const visibleText = (el: Element) => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll('[role="tooltip"]').forEach((tip) => tip.remove());
    return copy.textContent;
  };

  it("comes right before Valor entregue, with the four tiles", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf("Quadros sugeridos pela IA")).toBe(
      headings.indexOf("Valor entregue") - 1,
    );
    expect(block()).toHaveTextContent(
      "Respostas ao botão Sugerir quadros no período. Taxa de aceitação = aceitas ÷ (aceitas + Agora não).",
    );
    expect(tiles()).toEqual([
      "Taxa de aceitação | 42,8% | 301 de 703 respondidas viraram quadro",
      "Dispensadas (Agora não) | 402 | 57,2% das respondidas · 157 sem resposta",
      "Aceitaram pelo menos uma | 37 de 52 | pessoas que abriram as sugestões",
      "Ainda em uso após 14 dias | 76% | dos quadros aceitos, com post-it aberto ou visita",
    ]);
  });

  it("shows '—' when no accepted board is 14 days old yet", () => {
    const base = metrics().suggestions;
    const tilesValue = base.tiles.hidden ? null : base.tiles.value;
    render(
      <KpisScreen
        metrics={metrics({
          suggestions: {
            ...base,
            tiles: { hidden: false, value: { ...tilesValue!, acceptedOld: 0, inUseShare: null } },
          },
        })}
        cap={100}
        oauthTesting={false}
      />,
    );
    expect(tiles()[3]).toBe(
      "Ainda em uso após 14 dias | — | nenhum quadro aceito tem 14 dias ainda",
    );
  });

  it("hides every tile under 10 people, with the usual tooltip", () => {
    render(
      <KpisScreen
        metrics={metrics({ suggestions: { ...metrics().suggestions, tiles: { hidden: true } } })}
        cap={100}
        oauthTesting={false}
      />,
    );
    expect(tiles()).toEqual([
      "Taxa de aceitação | oculto | menos de 10 pessoas no período",
      "Dispensadas (Agora não) | oculto | menos de 10 pessoas no período",
      "Aceitaram pelo menos uma | oculto | menos de 10 pessoas no período",
      "Ainda em uso após 14 dias | oculto | menos de 10 pessoas no período",
    ]);
    expect(
      within(block()).getAllByRole("img", { name: "Turma com menos de 10 pessoas" }),
    ).toHaveLength(4);
  });

  it("draws one 100% bar per position, hiding a small one on its own", () => {
    render(<KpisScreen metrics={metrics()} cap={100} oauthTesting={false} />);
    const figure = block().querySelector("figure")!;
    expect(figure.querySelector("figcaption")).toHaveTextContent("Respostas por posição na lista");
    expect(figure).toHaveTextContent("Não mostramos os nomes dos quadros");
    const first = within(figure).getByRole("img", {
      name: "1ª sugestão: 142 aceitas, 121 com Agora não",
    });
    const [accepted, dismissed] = [...first.children] as HTMLElement[];
    expect(accepted).toHaveClass("bg-black");
    expect(accepted.style.width).toBe("54%");
    expect(dismissed).toHaveClass("bg-gray-700");
    expect(first).toHaveClass("gap-0.5");
    expect(visibleText(figure)).toContain("1ª sugestão54% aceitas");
    expect(visibleText(figure)).toContain("2ª sugestão42,2% aceitas");
    expect(
      within(figure).getByRole("img", { name: "3ª sugestão: menos de 10 pessoas responderam" }),
    ).toBeInTheDocument();
    expect(visibleText(figure)).toContain("3ª sugestãooculto");
  });

  it("has no axe violations with hidden tiles", async () => {
    const { container } = render(
      <KpisScreen
        metrics={metrics({ suggestions: { ...metrics().suggestions, tiles: { hidden: true } } })}
        cap={100}
        oauthTesting
      />,
    );
    await expectNoAxeViolations(container);
  });
});
