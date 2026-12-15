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
    resolved: false,
    time: { conversationChars: 0, savedChars: 0, cardChars: 0 },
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
      "Aguardando · 0",
      "Resolvidos · 0",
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

  it("hides the filter of a type switched off in Settings", () => {
    show({ hiddenCategories: ["GOOD_TO_KNOW", "DEADLINE"] });
    expect(screen.queryByRole("button", { name: /^Para saber/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Prazos/ })).not.toBeInTheDocument();
    expect(filter(/^Todas · 4$/)).toBeInTheDocument();
    expect(filter(/^Precisa responder/)).toBeInTheDocument();
    expect(filter(/^Resolvidos/)).toBeInTheDocument();
  });

  it("shows every note when the URL's filter is switched off", () => {
    show({ initialFilter: "DEADLINE", hiddenCategories: ["DEADLINE"] });
    expect(filter(/^Todas/)).toHaveAttribute("aria-pressed", "true");
    expect(titles()).toHaveLength(4);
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

describe("the card's buttons (PRD 0002 req. 11–17; tasks 5.3–5.6)", () => {
  function fakeFeedback(
    overrides: Partial<Record<"done" | "reject" | "reopen" | "undo", unknown>> = {},
  ) {
    return {
      done: vi.fn(async () => ({ ok: true as const, eventId: "e2" })),
      reject: vi.fn(async () => ({ ok: true as const, eventId: "e3" })),
      reopen: vi.fn(async () => ({ ok: true as const, eventId: "e4" })),
      undo: vi.fn(async () => ({ ok: true })),
      ...overrides,
    } as unknown as NonNullable<Parameters<typeof BoardScreen>[0]["feedback"]> &
      Record<"done" | "reject" | "reopen" | "undo", ReturnType<typeof vi.fn>>;
  }

  afterEach(() => refresh.mockClear());

  const noteNamed = (title: string) => screen.getByRole("article", { name: title });
  const resolveButton = (title: string) =>
    within(noteNamed(title)).getByRole("button", { name: "Marcar como resolvido" });
  const rejectButton = (title: string) =>
    within(noteNamed(title)).getByRole("button", { name: "Onde erramos?" });

  const measured = note({
    title: "Contrato revisado",
    time: { conversationChars: 7200, savedChars: 7020, cardChars: 180 },
    sortAt: "2026-12-01T09:00:00.000Z",
  });

  it("puts a check and a thumbs-down on each note, with tooltips, and no menu", async () => {
    const { container } = show({ feedback: fakeFeedback() });
    expect(screen.getAllByRole("button", { name: "Marcar como resolvido" })).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "Onde erramos?" })).toHaveLength(4);
    expect(rejectButton("Documentos do contador")).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("button", { name: /^Mais ações/ })).toBeNull();
    const check = resolveButton("Documentos do contador");
    expect(check).toHaveAccessibleDescription("Resolvido");
    await userEvent.hover(check);
    const tip = within(check.parentElement!).getByRole("tooltip");
    expect(tip).toHaveTextContent("Resolvido");
    expect(tip).toHaveClass("block");
    await userEvent.unhover(check);
    expect(tip).toHaveClass("hidden");
    // White on cream, lime and gray notes; gray-400 on the white Needs action note.
    expect(resolveButton("Inscrição no plano de saúde")).toHaveClass("bg-gray-400");
    expect(check).toHaveClass("bg-white");
    await expectNoAxeViolations(container);
  });

  it("the check resolves the note at once, saves, and shows the time saved", async () => {
    const feedback = fakeFeedback();
    show({ notes: [...notes, measured], feedback });
    await userEvent.click(resolveButton("Contrato revisado"));
    expect(feedback.done).toHaveBeenCalledWith(measured.id);
    expect(screen.queryByRole("article", { name: "Contrato revisado" })).toBeNull();
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 4");
    expect(filter(/^Resolvidos/)).toHaveTextContent("Resolvidos · 1");
    expect(
      await screen.findByText("Resolvido! Você economizou 6 min 1 s com este post-it."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "7.200 caracteres da conversa viraram um card de 180. Movido para Resolvidos.",
      ),
    ).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("never says 0 s for a note with no measured conversation (D36)", async () => {
    show({ feedback: fakeFeedback() });
    await userEvent.click(resolveButton("Documentos do contador"));
    expect(await screen.findByText("Resolvido! Movido para Resolvidos.")).toBeInTheDocument();
    expect(screen.queryByText(/economizou/)).toBeNull();
  });

  it("Desfazer brings a resolved note back and undoes the saved click", async () => {
    const feedback = fakeFeedback();
    show({ feedback });
    await userEvent.click(resolveButton("Documentos do contador"));
    await userEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    expect(feedback.undo).toHaveBeenCalledWith("e2");
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 4");
    expect(filter(/^Resolvidos/)).toHaveTextContent("Resolvidos · 0");
  });

  it("puts the note back and says so when saving fails", async () => {
    show({ feedback: fakeFeedback({ done: vi.fn(async () => ({ ok: false })) }) });
    await userEvent.click(resolveButton("Documentos do contador"));
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("resolves the note again when the undo fails", async () => {
    show({ feedback: fakeFeedback({ undo: vi.fn(async () => ({ ok: false })) }) });
    await userEvent.click(resolveButton("Documentos do contador"));
    await userEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    expect(await screen.findByText("Não foi possível desfazer.")).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Documentos do contador" })).toBeNull();
    expect(filter(/^Resolvidos/)).toHaveTextContent("Resolvidos · 1");
  });

  it("moves focus to the next note's check button", async () => {
    show({ feedback: fakeFeedback() });
    // Newest first: Entrevistas, Inscrição, Documentos, Renovação.
    await userEvent.click(resolveButton("Inscrição no plano de saúde"));
    expect(document.activeElement).toBe(resolveButton("Documentos do contador"));
  });

  it("lists resolved notes under Resolvidos, untilted, with Reabrir", async () => {
    const done = note({ title: "Pagamento confirmado", resolved: true });
    const feedback = fakeFeedback();
    show({ notes: [...notes, done], feedback });
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 4");
    expect(screen.queryByRole("article", { name: "Pagamento confirmado" })).toBeNull();
    await userEvent.click(filter(/^Resolvidos/));
    expect(window.location.search).toBe("?filtro=resolvidos");
    expect(titles()).toEqual(["Pagamento confirmado"]);
    const card = noteNamed("Pagamento confirmado");
    expect(card).toHaveClass("opacity-85");
    expect(card.style.getPropertyValue("--note-tilt")).toBe("0deg");
    expect(within(card).queryByRole("button", { name: "Marcar como resolvido" })).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "Reabrir" }));
    expect(feedback.reopen).toHaveBeenCalledWith(done.id);
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 5");
    expect(filter(/^Resolvidos/)).toHaveTextContent("Resolvidos · 0");
    expect(
      screen.getByText(
        "Nada resolvido ainda. Quando terminar um post-it, clique no botão de check para trazê-lo para cá.",
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText("O post-it voltou para o quadro.")).toBeInTheDocument();
  });

  it("the thumbs-down asks why; Enviar rejects the note with the reasons", async () => {
    const feedback = fakeFeedback();
    const { baseElement } = show({ feedback });
    const opener = rejectButton("Documentos do contador");
    await userEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Onde erramos?" });
    expect(dialog).toHaveAccessibleDescription(/^Sobre o post-it Documentos do contador\./);
    const boxes = within(dialog).getAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")?.textContent)).toEqual([
      "Categorizado errado",
      "Resumo não estava bom",
      "Fora do período selecionado",
    ]);
    expect(document.activeElement).toBe(boxes[0]);
    const send = within(dialog).getByRole("button", { name: "Enviar" });
    expect(send).toBeDisabled();
    await userEvent.click(boxes[2]);
    await userEvent.click(boxes[0]);
    expect(send).toBeEnabled();
    await expectNoAxeViolations(baseElement);
    await userEvent.click(send);
    expect(feedback.reject).toHaveBeenCalledWith(notes[1].id, ["WRONG_CATEGORY", "OUT_OF_PERIOD"]);
    expect(screen.queryByRole("article", { name: "Documentos do contador" })).toBeNull();
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 3");
    expect(filter(/^Resolvidos/)).toHaveTextContent("Resolvidos · 0");
    expect(
      await screen.findByText("Obrigado. O post-it saiu do quadro e foi para Rejeitados."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(feedback.undo).toHaveBeenCalledWith("e3");
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
  });

  it("Cancelar closes the dialog without saving, and a new opening starts unchecked", async () => {
    const feedback = fakeFeedback();
    show({ feedback });
    await userEvent.click(rejectButton("Documentos do contador"));
    await userEvent.click(screen.getAllByRole("checkbox")[1]);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(feedback.reject).not.toHaveBeenCalled();
    expect(noteNamed("Documentos do contador")).toBeInTheDocument();
    await userEvent.click(rejectButton("Renovação da Northwind"));
    expect(screen.getAllByRole("checkbox").map((b) => (b as HTMLInputElement).checked)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("focuses the search field when the last note leaves", async () => {
    show({ notes: [notes[0]], feedback: fakeFeedback() });
    await userEvent.click(rejectButton("Renovação da Northwind"));
    await userEvent.click(screen.getAllByRole("checkbox")[0]);
    await userEvent.click(screen.getByRole("button", { name: "Enviar" }));
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.getByRole("heading", { name: "Nada no seu quadro agora" })).toBeInTheDocument();
  });

  it("has no buttons without feedback actions", () => {
    show();
    expect(screen.queryByRole("button", { name: "Marcar como resolvido" })).toBeNull();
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

describe("Aguardando post-its on the board (PRD 0005 req. 4, 15, 26–28)", () => {
  const cycle = (state: "WAITING" | "DUE") => ({
    state,
    outcome: "OPEN" as const,
    sentAt: "2026-12-02T13:00:00.000Z",
    lastNudgeAt: null,
    dueAt: state === "DUE" ? "2026-12-05T13:00:00.000Z" : "2026-12-12T13:00:00.000Z",
    bouncedAt: null,
    autoReplyAt: null,
    waitFor: "a proposta revisada",
    recipient: { name: "Tomás Ibarra", email: "tomas@example.com", company: null },
    nudgesInThread: 0,
    nudgesOffChannel: 0,
    gmailUrl: "https://mail.google.com/mail/u/0/#all/abc",
  });
  const due = note({
    category: "AWAITING_REPLY",
    title: "Proposta para a Northwind",
    sortAt: "2026-12-05T13:00:00.000Z",
    awaiting: cycle("DUE"),
  });
  const waiting = note({
    category: "AWAITING_REPLY",
    title: "Orçamento da gráfica",
    sortAt: "2026-12-02T13:00:00.000Z",
    awaiting: cycle("WAITING"),
  });
  const feedback = () =>
    ({
      done: vi.fn(async () => ({ ok: true as const, eventId: "e1" })),
      reject: vi.fn(async () => ({ ok: true as const, eventId: "e2" })),
      reopen: vi.fn(async () => ({ ok: true as const, eventId: "e3" })),
      undo: vi.fn(async () => ({ ok: true })),
    }) as const;
  const nudge = () => ({
    write: vi.fn(async () => ({ ok: true as const, text: "Oi, Tomás!" })),
    offChannel: vi.fn(async () => ({ ok: true as const, nudgeId: "u1", businessDays: 3 })),
    undoOffChannel: vi.fn(async () => ({ ok: true })),
  });

  afterEach(() => refresh.mockClear());

  it("shows only the due one in Todas, and both under Aguardando", async () => {
    const { container } = show({ notes: [...notes, due, waiting], nudge: nudge() });
    expect(filter(/^Todas/)).toHaveTextContent("Todas · 5");
    expect(filter(/^Aguardando/)).toHaveTextContent("Aguardando · 2");
    expect(titles()).toContain("Proposta para a Northwind");
    expect(titles()).not.toContain("Orçamento da gráfica");
    await userEvent.click(filter(/^Aguardando/));
    expect(titles()).toEqual(["Proposta para a Northwind", "Orçamento da gráfica"]);
    expect(window.location.search).toBe("?filtro=aguardando");
    await expectNoAxeViolations(container);
  });

  it("hides the filter when the switch is off, and says when nobody owes a reply", async () => {
    const { unmount } = show({ hiddenCategories: ["AWAITING_REPLY"] });
    expect(screen.queryByRole("button", { name: /^Aguardando/ })).toBeNull();
    unmount();
    show({ initialFilter: "AWAITING_REPLY" });
    expect(screen.getByText("Ninguém deve resposta a você. Tudo em dia!")).toBeInTheDocument();
  });

  it("closes with its own words: no hourglass, no time saved", async () => {
    const actions = feedback();
    show({ notes: [due], feedback: actions });
    const check = within(
      screen.getByRole("article", { name: "Proposta para a Northwind" }),
    ).getByRole("button", { name: "Não preciso mais da resposta" });
    await userEvent.click(check);
    expect(actions.done).toHaveBeenCalledWith(due.id);
    expect(await screen.findByText("Encerrado. Movido para Resolvidos.")).toBeInTheDocument();
    expect(screen.queryByText(/economizou/)).toBeNull();
    expect(screen.getByRole("button", { name: "Desfazer" })).toBeInTheDocument();
  });

  it("names the first reject reason Eu não esperava resposta, saved as WRONG_CATEGORY", async () => {
    const actions = feedback();
    show({ notes: [due], feedback: actions });
    await userEvent.click(screen.getByRole("button", { name: "Onde erramos?" }));
    const dialog = screen.getByRole("dialog", { name: "Onde erramos?" });
    const first = within(dialog).getAllByRole("checkbox")[0];
    expect(first.closest("label")).toHaveTextContent("Eu não esperava resposta");
    await userEvent.click(first);
    await userEvent.click(within(dialog).getByRole("button", { name: "Enviar" }));
    expect(actions.reject).toHaveBeenCalledWith(due.id, ["WRONG_CATEGORY"]);
  });

  it("Já cobrei por outro canal restarts the wait, with Desfazer", async () => {
    const actions = nudge();
    show({ notes: [due], nudge: actions });
    await userEvent.click(screen.getByRole("button", { name: /^Cobrar resposta/ }));
    const dialog = screen.getByRole("dialog", { name: "Cobrar resposta" });
    expect(await within(dialog).findByText("Oi, Tomás!")).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Já cobrei por outro canal" }),
    );
    expect(actions.offChannel).toHaveBeenCalledWith(due.id);
    expect(
      await screen.findByText("Prazo reiniciado. A gente avisa de novo em 3 dias úteis."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(actions.undoOffChannel).toHaveBeenCalledWith("u1");
  });

  // PRD 0010 req. 9–10, 22 (D235).
  it("locks the Aguardando post-its, keeping the filter and its count", async () => {
    const contact = { upgradeUrl: "https://pinbox.app/assinar", supportEmail: null };
    const { container } = show({
      notes: [...notes, due, waiting],
      nudge: nudge(),
      nudgeLocked: true,
      contact,
    });
    expect(filter(/^Aguardando/)).toHaveTextContent("Aguardando · 2");
    await userEvent.click(filter(/^Aguardando/));
    const locked = screen.getAllByRole("note", { name: "Cobrança de resposta desativada" });
    expect(locked).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Cobrar resposta/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Proposta para a Northwind" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "Assine agora" })).toHaveLength(2);
    await expectNoAxeViolations(container);
  });

  it("closes a dialog opened before the switch when the server says FEATURE_LOCKED", async () => {
    const actions = {
      ...nudge(),
      write: vi.fn(async () => ({ ok: false as const, error: "FEATURE_LOCKED" as const })),
    };
    show({ notes: [due], nudge: actions, contact: { upgradeUrl: null, supportEmail: "a@b.co" } });
    await userEvent.click(screen.getByRole("button", { name: /^Cobrar resposta/ }));
    expect(
      await screen.findByText("A cobrança de resposta está desativada na sua conta."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "suporte" })).toHaveAttribute("href", "mailto:a@b.co");
    expect(screen.queryByRole("dialog", { name: "Cobrar resposta" })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("says why when Já cobrei por outro canal comes back FEATURE_LOCKED", async () => {
    const actions = {
      ...nudge(),
      offChannel: vi.fn(async () => ({ ok: false as const, error: "FEATURE_LOCKED" as const })),
    };
    show({ notes: [due], nudge: actions });
    await userEvent.click(screen.getByRole("button", { name: /^Cobrar resposta/ }));
    const dialog = screen.getByRole("dialog", { name: "Cobrar resposta" });
    await within(dialog).findByText("Oi, Tomás!");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Já cobrei por outro canal" }),
    );
    expect(
      await screen.findByText("A cobrança de resposta está desativada na sua conta."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Fale com o suporte do Pinbox para reativar\./)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });
});
