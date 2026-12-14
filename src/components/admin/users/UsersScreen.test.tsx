import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserDetails, UsersPage } from "@/server/admin/users";
import { ToastProvider } from "@/components/ui/Toast";
import { expectNoAxeViolations } from "../../../../tests/axe";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/admin/usuarios",
  // Read live, so a rerender after pushState sees the drawer's ?usuario=.
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const openUser = vi.fn();
const resyncUser = vi.fn();
const deleteUser = vi.fn();
const setUserFeature = vi.fn();
const actions = { openUser, resyncUser, deleteUser, setUserFeature };

const { UsersScreen } = await import("./UsersScreen");

const now = new Date("2026-12-16T12:40:00Z"); // 09:40 in São Paulo
const ANA = "01a25cd4-0000-7000-8000-000000000001";
const BETO = "01a266f4-0000-7000-8000-000000000002";

const page: UsersPage = {
  rows: [
    {
      id: BETO,
      name: null,
      email: "beto@exemplo.com",
      createdAt: new Date("2026-12-07T15:00:00Z"),
      lastSeenAt: new Date("2026-12-08T13:00:00Z"),
      gmail: "NEEDS_RECONNECT",
      ai: { provider: null, state: "NONE" },
      notes: 0,
      off: ["FOLLOW_UP_NUDGE", "BOARD_SUGGESTIONS"],
    },
    {
      id: ANA,
      name: "Ana Souza",
      email: "ana@exemplo.com",
      createdAt: new Date("2026-10-19T15:00:00Z"),
      lastSeenAt: new Date("2026-12-16T12:12:00Z"),
      gmail: "CONNECTED",
      ai: { provider: "ANTHROPIC", state: "WORKING" },
      notes: 64,
      off: [],
    },
  ],
  matches: 2,
  counts: { todos: 61, gmail: 3, ia: 5, inativos: 9 },
  page: 1,
  pages: 3,
};

const details: UserDetails = {
  id: ANA,
  name: "Ana Souza",
  email: "ana@exemplo.com",
  createdAt: new Date("2026-10-19T15:00:00Z"),
  timeZone: "America/Sao_Paulo",
  gmail: {
    state: "CONNECTED",
    lastSyncedAt: new Date("2026-12-16T12:38:00Z"),
    error: { code: "gmail_unauthorized", at: new Date("2026-12-05T21:21:00Z") },
  },
  ai: { provider: "ANTHROPIC", state: "WORKING", model: "claude-sonnet-5-5", error: null },
  usage: {
    notes: 64,
    rejected: 3,
    awaiting: 5,
    savedMinutes: 662,
    activeDays: 24,
    lastSeenAt: now,
  },
  isStaff: false,
  features: { followUpNudge: true, boardSuggestions: true },
};

function show(props: Partial<Parameters<typeof UsersScreen>[0]> = {}) {
  return render(
    <ToastProvider>
      <UsersScreen
        data={page}
        query={{ q: "", filter: "todos", page: 1 }}
        now={now}
        staffName="Equipe Teste"
        canDelete
        canEditFeatures
        actions={actions}
        {...props}
      />
    </ToastProvider>,
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/admin/usuarios");
  openUser.mockResolvedValue({ details, openedAt: now });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("UsersScreen (req. 25–27)", () => {
  it("shows the filters with counts, the table and the line under it", () => {
    show();
    const filters = screen.getByRole("group", { name: "Filtrar usuários" });
    expect(within(filters).getByRole("button", { name: "Todos · 61" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(filters).getByRole("button", { name: "Gmail com erro · 3" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const table = screen.getByRole("table", { name: "Usuários do Pinbox" });
    const [, beto, ana] = within(table).getAllByRole("row");
    expect(within(ana).getByRole("rowheader")).toHaveTextContent("Ana Souzaana@exemplo.com");
    expect(within(ana).getByText("01a25cd4…")).toBeInTheDocument();
    expect(within(ana).getByText("19/10/2026")).toBeInTheDocument();
    expect(within(ana).getByText("Conectado")).toHaveClass("bg-primary");
    expect(within(ana).getByText("Anthropic (Claude)")).toBeInTheDocument();
    expect(within(ana).getByText("Hoje, 09:12")).toBeInTheDocument();
    expect(within(ana).getByText("64")).toBeInTheDocument();
    // No name: the email is the name, shown once.
    expect(within(beto).getByRole("rowheader")).toHaveTextContent(/^beto@exemplo\.com$/);
    expect(within(beto).getByText("Precisa reconectar")).toHaveClass("bg-error");
    expect(within(beto).getByText("Nenhuma")).toBeInTheDocument();
    expect(within(beto).getByText("Não conectada")).toHaveClass("decoration-error");
    expect(within(beto).getByText("08/12")).toBeInTheDocument();
    expect(screen.getByText("Mostrando 2 de 2 · os mais recentes primeiro")).toBeInTheDocument();
    const pages = screen.getByRole("navigation", { name: "Páginas" });
    expect(within(pages).getByRole("link", { name: "Próxima" })).toHaveAttribute(
      "href",
      "/admin/usuarios?pagina=2",
    );
  });

  it("updates the URL 300 ms after typing stops, back on page 1", () => {
    vi.useFakeTimers();
    show({ query: { q: "", filter: "ia", page: 2 } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar por nome, e-mail ou ID" }), {
      target: { value: "ana " },
    });
    act(() => vi.advanceTimersByTime(299));
    expect(router.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(router.replace).toHaveBeenCalledWith("/admin/usuarios?q=ana&filtro=ia", {
      scroll: false,
    });
  });

  it("filters, keeping the search", () => {
    show({ query: { q: "ana", filter: "todos", page: 1 } });
    fireEvent.click(screen.getByRole("button", { name: "Inativos há 4+ dias · 9" }));
    expect(router.push).toHaveBeenCalledWith("/admin/usuarios?q=ana&filtro=inativos", {
      scroll: false,
    });
  });

  it("says when nobody matches", () => {
    show({
      data: { ...page, rows: [], matches: 0, pages: 1 },
      query: { q: "zzz", filter: "todos", page: 1 },
    });
    expect(screen.getByText("Ninguém encontrado com “zzz”.")).toBeInTheDocument();
    expect(screen.getByText("Mostrando 0 de 0 · os mais recentes primeiro")).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = show();
    await expectNoAxeViolations(container);
  });
});

describe("the drawer (req. 28–31)", () => {
  it("opens from Detalhes with ?usuario=, once, with codes and counts only", async () => {
    const view = show();
    fireEvent.click(screen.getByRole("button", { name: "Ver detalhes de Ana Souza" }));
    expect(window.location.search).toBe(`?usuario=${ANA}`);
    view.rerender(
      <ToastProvider>
        <UsersScreen
          data={page}
          query={{ q: "", filter: "todos", page: 1 }}
          now={now}
          staffName="Equipe Teste"
          canDelete
          canEditFeatures
          actions={actions}
        />
      </ToastProvider>,
    );
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    expect(openUser).toHaveBeenCalledTimes(1);
    expect(openUser).toHaveBeenCalledWith(ANA);
    expect(
      within(drawer).getByText(/Equipe Teste abriu esta conta hoje às 09:40\./),
    ).toBeInTheDocument();
    expect(within(drawer).getByText(ANA)).toBeInTheDocument();
    expect(within(drawer).getByText("Beta gratuito")).toBeInTheDocument();
    expect(within(drawer).getByText("há 2 min")).toBeInTheDocument();
    expect(within(drawer).getByText("gmail_unauthorized · 05/12 18:21")).toBeInTheDocument();
    expect(within(drawer).getByText("claude-sonnet-5-5")).toBeInTheDocument();
    const usage = within(drawer).getByRole("region", { name: "Uso nos últimos 30 dias" });
    expect(within(usage).getByText("24")).toBeInTheDocument();
    expect(
      within(drawer).getByText(/pelas regras do Google, a equipe não lê dados do Gmail/),
    ).toBeInTheDocument();
    await expectNoAxeViolations(drawer);
  });

  it("asks for a new sync and says so", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    resyncUser.mockResolvedValue("requested");
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    fireEvent.click(within(drawer).getByRole("button", { name: "Pedir nova sincronização" }));
    expect(
      await screen.findByText("Nova sincronização pedida para Ana Souza."),
    ).toBeInTheDocument();
    expect(resyncUser).toHaveBeenCalledWith(ANA);
  });

  it("deletes only once the email is typed, then refreshes the list", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    deleteUser.mockResolvedValue("deleted");
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    fireEvent.click(within(drawer).getByRole("button", { name: "Excluir conta…" }));
    const confirm = screen.getByRole("alertdialog", { name: "Excluir a conta de Ana Souza?" });
    const button = within(confirm).getByRole("button", { name: "Excluir conta" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(deleteUser).not.toHaveBeenCalled();

    const field = within(confirm).getByLabelText("Para confirmar, digite o e-mail da conta");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: " ANA@exemplo.com" } });
    expect(button).not.toHaveAttribute("aria-disabled");
    await expectNoAxeViolations(confirm);
    fireEvent.click(button);
    expect(
      await screen.findByText("Conta de Ana Souza excluída. O registro de acesso guarda quem fez."),
    ).toBeInTheDocument();
    expect(deleteUser).toHaveBeenCalledWith(ANA, " ANA@exemplo.com");
    expect(router.refresh).toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("keeps the drawer open when the confirmation is cancelled", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    const opener = within(drawer).getByRole("button", { name: "Excluir conta…" });
    fireEvent.click(opener);
    const confirm = screen.getByRole("alertdialog", { name: "Excluir a conta de Ana Souza?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(confirm).not.toHaveAttribute("open"));
    expect(drawer).toHaveAttribute("open");
    expect(window.location.search).toBe(`?usuario=${ANA}`);
  });

  it("hides Excluir conta… for SUPPORT and for staff accounts", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    const support = show({ canDelete: false });
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    expect(within(drawer).queryByRole("button", { name: "Excluir conta…" })).toBeNull();

    support.unmount();

    // A staff account, even for an ADMIN: remove it from the staff first (D157).
    openUser.mockResolvedValue({ details: { ...details, isStaff: true }, openedAt: now });
    show();
    const staffDrawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    expect(within(staffDrawer).queryByRole("button", { name: "Excluir conta…" })).toBeNull();
    expect(within(staffDrawer).getByText(/Conta da equipe/)).toBeInTheDocument();
  });

  it("closes and says so when the account is gone", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    openUser.mockResolvedValue(null);
    show();
    expect(await screen.findByText("Essa conta não existe mais.")).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  // PRD 0010 §4.2: "Funcionalidades" and the padlock.
  it("shows a padlock next to names with a feature off, named after what is off (req. 7)", () => {
    show();
    const beto = screen.getByRole("rowheader", { name: /beto@exemplo.com/ });
    const lock = within(beto).getByRole("img", {
      name: "cobrança de resposta e sugestão de quadros desativadas",
    });
    expect(lock).toHaveAttribute("title", "cobrança de resposta e sugestão de quadros desativadas");
    const ana = screen.getByRole("rowheader", { name: /Ana Souza/ });
    expect(within(ana).queryByRole("img")).toBeNull();
  });

  it("lists both features between Conexões and Uso, with switches (req. 5)", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    openUser.mockResolvedValue({
      details: { ...details, features: { followUpNudge: false, boardSuggestions: true } },
      openedAt: now,
    });
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    const headings = within(drawer)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Conta", "Conexões", "Funcionalidades", "Uso nos últimos 30 dias"]);
    const section = within(drawer).getByRole("region", { name: "Funcionalidades" });
    expect(section).toHaveTextContent(
      "Desativada, a função aparece com um cadeado para a pessoa e não pode ser usada. Vale na hora e fica no registro de acesso.",
    );
    const nudge = within(section).getByRole("switch", { name: "Cobrança de resposta" });
    const suggest = within(section).getByRole("switch", { name: "Sugestão de quadros por IA" });
    expect(nudge).toHaveAttribute("aria-checked", "false");
    expect(nudge).toHaveAccessibleDescription(
      "Botão Cobrar e a mensagem pronta nos post-its Aguardando. Desativada · a pessoa vê o cadeado",
    );
    expect(suggest).toHaveAttribute("aria-checked", "true");
    expect(suggest).toHaveAccessibleDescription("Botão Sugerir quadros na barra lateral. Ativada");
    expect(within(section).queryByText("Só administradores podem mudar.")).toBeNull();
  });

  it("saves a switch, says so, and puts the padlock in the table (req. 6)", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    setUserFeature.mockResolvedValue("saved");
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    fireEvent.click(within(drawer).getByRole("switch", { name: "Cobrança de resposta" }));
    expect(setUserFeature).toHaveBeenCalledWith(ANA, "FOLLOW_UP_NUDGE", false);
    expect(
      await screen.findByText(
        "Cobrança de resposta desativada para Ana Souza. Registrado no log de acesso.",
      ),
    ).toBeInTheDocument();
    expect(within(drawer).getByRole("switch", { name: "Cobrança de resposta" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    const ana = screen.getByRole("rowheader", { name: /Ana Souza/, hidden: true });
    expect(
      within(ana).getByRole("img", { name: "cobrança de resposta desativada", hidden: true }),
    ).toBeInTheDocument();
  });

  it("puts the switch back and says so when saving fails", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    setUserFeature.mockResolvedValue("failed");
    show();
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    const suggest = within(drawer).getByRole("switch", { name: "Sugestão de quadros por IA" });
    fireEvent.click(suggest);
    expect(await screen.findByText("Não deu para salvar. Tente de novo.")).toBeInTheDocument();
    expect(suggest).toHaveAttribute("aria-checked", "true");
  });

  it("shows SUPPORT the switches read-only (D234)", async () => {
    window.history.replaceState(null, "", `/admin/usuarios?usuario=${ANA}`);
    show({ canDelete: false, canEditFeatures: false });
    const drawer = await screen.findByRole("dialog", { name: "Ana Souza" });
    const section = within(drawer).getByRole("region", { name: "Funcionalidades" });
    expect(section).toHaveTextContent("Só administradores podem mudar.");
    const nudge = within(section).getByRole("switch", { name: "Cobrança de resposta" });
    expect(nudge).toHaveAttribute("aria-disabled", "true");
    expect(nudge).not.toBeDisabled();
    fireEvent.click(nudge);
    expect(setUserFeature).not.toHaveBeenCalled();
    expect(nudge).toHaveAttribute("aria-checked", "true");
    await expectNoAxeViolations(drawer);
  });
});
