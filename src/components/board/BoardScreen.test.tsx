import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardNote } from "@/lib/board";
import type { SyncStatusData } from "@/lib/sync-status";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));
vi.mock("@/app/entrar/actions", () => ({ signInWithGoogle: vi.fn() }));

const { BoardScreen } = await import("./BoardScreen");
const { ToastProvider } = await import("../ui/Toast");

const NOW = "2026-12-09T15:00:00.000Z"; // Wednesday, 12:00 in São Paulo
const sync: SyncStatusData = {
  account: "ACTIVE",
  syncState: "IDLE",
  firstSyncDone: true,
  lastSyncedAt: "2026-12-09T14:58:00.000Z",
  lastSyncError: null,
  timeZone: "America/Sao_Paulo",
};

let seq = 0;
function note(overrides: Partial<BoardNote>): BoardNote {
  seq += 1;
  return {
    id: `n${seq}`,
    threadId: `t${seq}`,
    category: "NEEDS_REPLY",
    actionKind: null,
    title: `Nota ${seq}`,
    summary: "Resumo",
    task: null,
    dueDate: null,
    sortAt: `2026-12-0${seq}T10:00:00.000Z`,
    messageCount: 1,
    sender: { name: "Ana Ribeiro", email: "ana@example.com", company: null },
    people: ["Ana Ribeiro", "ana@example.com"],
    failed: false,
    ...overrides,
  };
}

const notes = [
  note({
    title: "Renovação da Northwind",
    sender: { name: "Dana Reyes", email: "dana@example.com", company: "Northwind" },
    people: ["Dana Reyes"],
  }),
  note({ category: "DEADLINE", title: "Documentos do contador", dueDate: "2026-12-14" }),
  note({
    category: "NEEDS_ACTION",
    title: "Inscrição no plano de saúde",
    actionKind: "FORM",
    task: "preencher o formulário",
  }),
  note({ title: "Entrevistas remarcadas" }),
];

function show(props: Partial<Parameters<typeof BoardScreen>[0]> = {}) {
  return render(
    <ToastProvider>
      <BoardScreen
        notes={notes}
        sync={sync}
        timeZone="America/Sao_Paulo"
        tilt
        now={NOW}
        initialFilter="ALL"
        llm={{ status: "CONNECTED", lastError: null }}
        waiting={0}
        hasSummary
        {...props}
      />
    </ToastProvider>,
  );
}

const titles = () =>
  screen.queryAllByRole("article").map((a) => within(a).getByRole("heading").textContent);
const filter = (name: RegExp) => screen.getByRole("button", { name });

afterEach(() => window.history.replaceState(null, "", "/"));

describe("BoardScreen (PRD req. 22–27, task 6.3)", () => {
  it("shows the date, title, sync status, search, filters and notes newest first", async () => {
    const { container } = show();
    expect(screen.getByText("Quarta-feira, 9 de dezembro")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Seu quadro" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Status da sincronização" })).toHaveTextContent(
      /^Sincronizado/,
    );
    expect(screen.getByRole("searchbox", { name: "Buscar resumos e pessoas" })).toBeInTheDocument();
    const group = screen.getByRole("group", { name: "Filtrar notas" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "Todas · 4",
      "Precisa responder · 2",
      "Precisa de ação · 1",
      "Prazos · 1",
      "Para saber · 0",
    ]);
    expect(filter(/^Todas/)).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Mostrando 4 de 4 notas")).toBeInTheDocument();
    expect(titles()).toEqual([
      "Entrevistas remarcadas",
      "Inscrição no plano de saúde",
      "Documentos do contador",
      "Renovação da Northwind",
    ]);
    await expectNoAxeViolations(container);
  });

  it("filters by one category and keeps it in the URL", async () => {
    show();
    await userEvent.click(filter(/^Prazos/));
    expect(filter(/^Prazos/)).toHaveAttribute("aria-pressed", "true");
    expect(filter(/^Todas/)).toHaveAttribute("aria-pressed", "false");
    expect(titles()).toEqual(["Documentos do contador"]);
    expect(screen.getByText("Mostrando 1 de 1 nota")).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/quadro?filtro=prazos");

    await userEvent.click(filter(/^Todas/));
    expect(window.location.pathname + window.location.search).toBe("/quadro");
  });

  it("starts on the filter from the URL", () => {
    show({ initialFilter: "NEEDS_ACTION" });
    expect(titles()).toEqual(["Inscrição no plano de saúde"]);
    expect(screen.getByText("A fazer: preencher o formulário")).toBeInTheDocument();
  });

  it("searches as the user types, by person too, inside the active filter", async () => {
    show();
    const search = screen.getByRole("searchbox");
    await userEvent.type(search, "dana");
    expect(titles()).toEqual(["Renovação da Northwind"]);
    expect(screen.getByText("Mostrando 1 de 4 notas")).toBeInTheDocument();
    // Counts stay the board's (D23).
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 4");

    await userEvent.clear(search);
    await userEvent.type(search, "renovacao");
    expect(titles()).toEqual(["Renovação da Northwind"]);
  });

  it("says when the search finds nothing", async () => {
    show();
    await userEvent.type(screen.getByRole("searchbox"), "boleto");
    expect(titles()).toEqual([]);
    expect(screen.getByText("Nenhuma nota encontrada para “boleto”.")).toBeInTheDocument();
    expect(screen.getByText("Mostrando 0 de 4 notas")).toBeInTheDocument();
  });

  it("says when a filter has no notes", async () => {
    show();
    await userEvent.click(filter(/^Para saber/));
    expect(screen.getByText("Nenhuma nota nesta categoria agora.")).toBeInTheDocument();
  });

  it("leans the notes only when the setting is on (D14)", () => {
    const { unmount } = show({ tilt: true });
    expect(
      screen
        .getAllByRole("article")
        .some((a) => a.style.getPropertyValue("--note-tilt") !== "0deg"),
    ).toBe(true);
    unmount();
    show({ tilt: false });
    for (const a of screen.getAllByRole("article"))
      expect(a.style.getPropertyValue("--note-tilt")).toBe("0deg");
  });
});

describe("empty and error states (task 6.5)", () => {
  afterEach(() => {
    vi.useRealTimers();
    refresh.mockClear();
  });

  it("asks to connect an AI, with the waiting count and a link to Settings (D2)", async () => {
    const { container } = show({
      notes: [],
      llm: { status: "NOT_CONFIGURED", lastError: null },
      waiting: 452,
      hasSummary: false,
      summary: <p>Resumo</p>,
    });
    expect(
      screen.getByRole("heading", { name: "Conecte uma IA para ver seus post-its" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("452 conversas estão esperando para virar post-it."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Conectar uma IA" })).toHaveAttribute(
      "href",
      "/configuracoes#conexao-ia",
    );
    // No summary card that could only say "your first summary arrives…", no filters.
    expect(screen.queryByText("Resumo")).toBeNull();
    expect(screen.queryByRole("group", { name: "Filtrar notas" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("shows the Erro banner above the notes, which stay (D8)", () => {
    show({ llm: { status: "ERROR", lastError: "AUTH" }, waiting: 3 });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Erro")).toBeInTheDocument();
    expect(alert).toHaveTextContent("A chave de API não foi aceita.");
    expect(alert).toHaveTextContent("3 conversas estão esperando para virar post-it.");
    expect(within(alert).getByRole("link", { name: "Abrir Configurações" })).toHaveAttribute(
      "href",
      "/configuracoes#conexao-ia",
    );
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("shows the import while the first sync runs, and refreshes every 5 s (D18)", () => {
    vi.useFakeTimers();
    show({ notes: [], sync: { ...sync, firstSyncDone: false, syncState: "FIRST_SYNC" } });
    expect(screen.getByRole("heading", { name: "Importando seus e-mails" })).toBeInTheDocument();
    vi.advanceTimersByTime(5_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("says how many are still being read, and refreshes while they are", () => {
    vi.useFakeTimers();
    show({ waiting: 12 });
    expect(
      screen.getByText("Lendo 12 conversas. As notas aparecem aqui aos poucos."),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(4);
    vi.advanceTimersByTime(5_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("says the board is empty when nothing is waiting, without refreshing", () => {
    vi.useFakeTimers();
    show({ notes: [] });
    expect(screen.getByRole("heading", { name: "Nada no seu quadro agora" })).toBeInTheDocument();
    vi.advanceTimersByTime(60_000);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("the note's ⋯ menu (task 6.6, D3)", () => {
  function fakeFeedback(
    overrides: Partial<Record<"notImportant" | "done" | "undo", unknown>> = {},
  ) {
    return {
      notImportant: vi.fn(async () => ({ ok: true as const, eventId: "e1" })),
      done: vi.fn(async () => ({ ok: true as const, eventId: "e2" })),
      undo: vi.fn(async () => ({ ok: true })),
      ...overrides,
    } as Parameters<typeof BoardScreen>[0]["feedback"] & Record<string, ReturnType<typeof vi.fn>>;
  }

  afterEach(() => refresh.mockClear());

  const noteNamed = (title: string) => screen.getByRole("article", { name: title });

  async function choose(title: string, item: "Não é importante" | "Concluído") {
    await userEvent.click(
      within(noteNamed(title)).getByRole("button", { name: `Mais ações: ${title}` }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: item }));
  }

  it("offers both actions in a 'Mais ações' menu on each note", async () => {
    show({ feedback: fakeFeedback() });
    const triggers = screen.getAllByRole("button", { name: /^Mais ações: / });
    expect(triggers).toHaveLength(4);
    await userEvent.click(triggers[0]);
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Não é importante",
      "Concluído",
    ]);
  });

  it("'Concluído' removes the note at once, saves, and offers Desfazer", async () => {
    const feedback = fakeFeedback();
    show({ feedback });
    await choose("Documentos do contador", "Concluído");
    expect(screen.queryByRole("article", { name: "Documentos do contador" })).toBeNull();
    expect(feedback.done).toHaveBeenCalledWith(notes[1].id);
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 3");
    expect(await screen.findByText("Marcado como concluído.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("'Não é importante' moves the note off the board", async () => {
    const feedback = fakeFeedback();
    show({ feedback });
    await choose("Renovação da Northwind", "Não é importante");
    expect(feedback.notImportant).toHaveBeenCalledWith(notes[0].id);
    expect(screen.queryByRole("article", { name: "Renovação da Northwind" })).toBeNull();
    expect(await screen.findByText("Movido para Ignorados.")).toBeInTheDocument();
  });

  it("Desfazer brings the note back and undoes the saved click", async () => {
    const feedback = fakeFeedback();
    show({ feedback });
    await choose("Documentos do contador", "Concluído");
    await userEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    expect(feedback.undo).toHaveBeenCalledWith("e2");
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 4");
  });

  it("puts the note back and says so when saving fails", async () => {
    show({ feedback: fakeFeedback({ done: vi.fn(async () => ({ ok: false })) }) });
    await choose("Documentos do contador", "Concluído");
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("hides the note again when the undo fails", async () => {
    show({ feedback: fakeFeedback({ undo: vi.fn(async () => ({ ok: false })) }) });
    await choose("Documentos do contador", "Concluído");
    await userEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    expect(await screen.findByText("Não foi possível desfazer.")).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Documentos do contador" })).toBeNull();
  });

  it("moves focus to the next note's menu", async () => {
    show({ feedback: fakeFeedback() });
    // Newest first: Entrevistas, Inscrição, Documentos, Renovação.
    await choose("Inscrição no plano de saúde", "Concluído");
    expect(document.activeElement).toBe(
      within(noteNamed("Documentos do contador")).getByRole("button", {
        name: "Mais ações: Documentos do contador",
      }),
    );
  });

  it("focuses the search field when the last note leaves", async () => {
    show({ notes: [notes[0]], feedback: fakeFeedback() });
    await choose("Renovação da Northwind", "Concluído");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.getByRole("heading", { name: "Nada no seu quadro agora" })).toBeInTheDocument();
  });

  it("has no menu without feedback actions", () => {
    show();
    expect(screen.queryByRole("button", { name: /^Mais ações/ })).toBeNull();
  });
});

describe("BoardScreen: reading window (PRD 0002 req. 7; task 3.4)", () => {
  it("shows the compact control with the active window and a link to the setting", async () => {
    const view = show({ readWindow: { active: 7, saved: 7 } });
    const group = screen.getByRole("radiogroup", { name: "Ler e-mails dos últimos" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["30 dias", "15 dias", "7 dias", "3 dias", "1 dia"]);
    expect(within(group).getByRole("radio", { checked: true })).toHaveTextContent("7 dias");
    expect(screen.getByRole("link", { name: "Mudar o padrão" })).toHaveAttribute(
      "href",
      "/configuracoes#periodo-de-leitura",
    );
    expect(screen.queryByText(/A IA só lê/)).not.toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it("loads another window through ?dias=, keeping the filter; the saved one drops it", async () => {
    push.mockClear();
    show({ readWindow: { active: 7, saved: 7 }, initialFilter: "DEADLINE" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "30 dias" }));
    expect(push).toHaveBeenLastCalledWith("/quadro?filtro=prazos&dias=30", { scroll: false });
  });

  it("keeps ?dias= when the filter changes, and says when it shows more than the AI reads", async () => {
    push.mockClear();
    show({ readWindow: { active: 30, saved: 7 } });
    expect(
      screen.getByText("A IA só lê os últimos 7 dias. Para ver mais, mude o padrão."),
    ).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^Prazos/ }));
    expect(window.location.pathname + window.location.search).toBe("/quadro?filtro=prazos&dias=30");
    await user.click(screen.getByRole("radio", { name: "7 dias" }));
    expect(push).toHaveBeenLastCalledWith("/quadro?filtro=prazos", { scroll: false });
  });
});
