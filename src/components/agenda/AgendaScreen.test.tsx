import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgendaEvent } from "@/lib/agenda";
import type { AgendaData } from "@/server/queries/agenda";
import { expectNoAxeViolations } from "../../../tests/axe";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
const hideAgendaEvent = vi.fn();
const undoHideAgendaEvent = vi.fn();
vi.mock("@/app/(app)/agenda/actions", () => ({ hideAgendaEvent, undoHideAgendaEvent }));

const { AgendaScreen } = await import("./AgendaScreen");
const { ToastProvider } = await import("../ui/Toast");

afterEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/agenda");
});

const ID = (n: number) => `0190a3c4-1111-7222-8333-94444555566${n}`;
const interview: AgendaEvent = {
  id: ID(1),
  title: "Entrevista: etapa de system design",
  start: "2026-12-10T13:00:00.000Z", // 10:00 in São Paulo
  end: "2026-12-10T14:30:00.000Z",
  allDay: false,
  location: "Sala 3 · escritório",
  participants: ["Priya Natarajan", "candidata"],
  status: "AWAITING_REPLY",
  reason: "A Priya propôs o novo horário e perguntou se você ainda conduz a etapa.",
  category: "NEEDS_REPLY",
  threadId: "t1",
  subject: "Entrevistas remarcadas para quinta",
};
const call: AgendaEvent = {
  ...interview,
  id: ID(2),
  title: "Call com a Northwind",
  start: "2026-12-10T14:00:00.000Z",
  end: "2026-12-10T15:00:00.000Z",
  status: "PROPOSED",
  participants: ["Dana Reyes"],
  threadId: "t2",
};
const deadline: AgendaEvent = {
  ...interview,
  id: ID(3),
  title: "Fim do preço atual",
  start: "2026-12-12T00:00:00.000Z",
  end: "2026-12-12T00:00:00.000Z",
  allDay: true,
  location: null,
  participants: [],
  status: "DEADLINE",
  category: "DEADLINE",
  reason: "O e-mail tem uma data limite.",
  threadId: "t3",
};

function data(overrides: Partial<AgendaData> = {}): AgendaData {
  return {
    timeZone: "America/Sao_Paulo",
    today: "2026-12-09",
    params: { week: "2026-12-07", view: "semana", eventId: null },
    events: [interview, call, deadline],
    selected: interview,
    upcoming: { count: 3, lastDay: "2026-12-12" },
    ...overrides,
  };
}

const renderAgenda = (d = data()) =>
  render(
    <ToastProvider>
      <AgendaScreen data={d} />
    </ToastProvider>,
  );

describe("AgendaScreen (PRD 0002 §4.8)", () => {
  it("shows the week with labelled event buttons and the selected event's details", async () => {
    const { container } = renderAgenda();
    expect(screen.getByRole("heading", { level: 1, name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "7 – 13 de dezembro de 2026" })).toBeInTheDocument();
    expect(screen.getByText("9")).toHaveAttribute("aria-current", "date");

    const block = screen.getByRole("button", {
      name: "Entrevista: etapa de system design, Qui 10/12, 10:00–11:30",
    });
    expect(block).toHaveClass("border-2", "border-black");
    // Overlapping events share the width.
    expect(block.style.width).toBe("calc(50% - 6px)");
    expect(
      screen.getByRole("button", { name: "Fim do preço atual, Sáb 12/12, dia todo" }),
    ).toBeInTheDocument();

    const panel = screen.getByRole("complementary", { name: "Detalhes do compromisso" });
    expect(within(panel).getByText("Aguardando sua resposta")).toBeInTheDocument();
    expect(within(panel).getByText("Qui 10/12 · 10:00–11:30")).toBeInTheDocument();
    expect(within(panel).getByText("Priya Natarajan e candidata")).toBeInTheDocument();
    expect(
      within(panel).getByRole("link", { name: "Entrevistas remarcadas para quinta" }),
    ).toHaveAttribute("href", "/conversa/t1");
    expect(within(panel).getByRole("link", { name: "Baixar .ics" })).toHaveAttribute(
      "href",
      `/agenda/${ID(1)}/ics`,
    );
    expect(panel).toHaveTextContent(
      "3 compromissos encontrados nos seus e-mails, de hoje até 12/12.",
    );
    await expectNoAxeViolations(container);
  });

  it("selects an event and keeps it in the URL (D52)", async () => {
    renderAgenda();
    await userEvent.click(screen.getByRole("button", { name: /^Fim do preço atual/ }));
    const panel = screen.getByRole("complementary");
    expect(within(panel).getByText("Prazo")).toBeInTheDocument();
    expect(within(panel).getByText("Sáb 12/12 · Dia todo")).toBeInTheDocument();
    expect(window.location.search).toBe(`?evento=${ID(3)}`);
    expect(push).not.toHaveBeenCalled();
  });

  it("moves between weeks and views through the URL", async () => {
    renderAgenda();
    await userEvent.click(screen.getByRole("button", { name: "Próxima semana" }));
    expect(push).toHaveBeenLastCalledWith("/agenda?semana=2026-12-14", { scroll: false });
    await userEvent.click(screen.getByRole("button", { name: "Semana anterior" }));
    expect(push).toHaveBeenLastCalledWith("/agenda?semana=2026-11-30", { scroll: false });
    await userEvent.click(screen.getByRole("radio", { name: "Lista" }));
    expect(push).toHaveBeenLastCalledWith("/agenda?vista=lista", { scroll: false });
    await userEvent.click(screen.getByRole("button", { name: "Hoje" }));
    expect(push).toHaveBeenLastCalledWith("/agenda", { scroll: false });
  });

  it("lists events by group, with the arrows off (req. 48)", async () => {
    const { container } = renderAgenda(
      data({ params: { week: "2026-12-07", view: "lista", eventId: null } }),
    );
    expect(screen.getByRole("heading", { name: "Próximos compromissos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Semana anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Próxima semana" })).toBeDisabled();
    const group = screen.getByRole("heading", { name: "Esta semana" }).closest("section")!;
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "Qui 10/12 · 10:00 Entrevista: etapa de system design Priya Natarajan e candidata",
      "Qui 10/12 · 11:00 Call com a Northwind Dana Reyes",
      "Sáb 12/12 Fim do preço atual",
    ]);
    await expectNoAxeViolations(container);
  });

  it("asks to pick an event when none is selected, and says when there are none", () => {
    renderAgenda(data({ events: [], selected: null, upcoming: { count: 0, lastDay: null } }));
    expect(
      screen.getByText("Clique num compromisso para ver de qual e-mail ele veio."),
    ).toBeInTheDocument();
    expect(screen.getByText("Nenhum compromisso nesta semana.")).toBeInTheDocument();
  });

  it("removes an event with 'Não é um compromisso' and brings it back with Desfazer (req. 51)", async () => {
    hideAgendaEvent.mockResolvedValue({ ok: true, feedbackId: ID(9) });
    undoHideAgendaEvent.mockResolvedValue({ ok: true });
    renderAgenda();
    await userEvent.click(screen.getByRole("button", { name: "Não é um compromisso" }));
    expect(hideAgendaEvent).toHaveBeenCalledWith(ID(1));
    expect(screen.queryByRole("button", { name: /^Entrevista/ })).not.toBeInTheDocument();
    expect(screen.getByText("Removido da agenda.")).toBeInTheDocument();
    expect(
      screen.getByText("Clique num compromisso para ver de qual e-mail ele veio."),
    ).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(undoHideAgendaEvent).toHaveBeenCalledWith(ID(9));
    expect(await screen.findByRole("button", { name: /^Entrevista/ })).toBeInTheDocument();
  });

  it("says so when the event can't be removed", async () => {
    hideAgendaEvent.mockResolvedValue({ ok: false, reason: "not_found" });
    renderAgenda();
    await userEvent.click(screen.getByRole("button", { name: "Não é um compromisso" }));
    expect(screen.getByText("Não foi possível remover. Tente de novo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Entrevista/ })).toBeInTheDocument();
  });
});
