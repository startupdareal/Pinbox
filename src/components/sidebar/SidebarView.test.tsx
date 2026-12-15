import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SuggestionActions } from "@/lib/board-suggestions";
import type { SyncStatusData } from "@/lib/sync-status";
import { ToastProvider } from "../ui/Toast";
import { expectNoAxeViolations } from "../../../tests/axe";
import type { SidebarViewProps } from "./SidebarView";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/quadro",
}));
vi.mock("@/app/entrar/actions", () => ({ signInWithGoogle: vi.fn() }));

const { SidebarView } = await import("./SidebarView");

const boards = [
  { id: "b1", name: "Mudança de janeiro" },
  { id: "b2", name: "Contratação" },
];

function renderSidebar(props: Partial<SidebarViewProps> = {}) {
  render(
    <SidebarView
      pathname="/quadro"
      email="ana@empresa.com.br"
      boards={[]}
      sync={null}
      {...props}
    />,
  );
  return screen.getByRole("navigation", { name: "Principal" });
}

function currentLinks(nav: HTMLElement) {
  return within(nav)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("aria-label") ?? link.textContent);
}

describe("SidebarView", () => {
  it("has the logo, gear, main links, + button and inbox (PRD req. 65)", () => {
    const nav = renderSidebar();
    const link = (name: string) => within(nav).getByRole("link", { name });

    expect(link("Pinbox")).toHaveAttribute("href", "/quadro");
    expect(link("Configurações")).toHaveAttribute("href", "/configuracoes");
    expect(link("Quadro")).toHaveAttribute("href", "/quadro");
    expect(link("Contatos")).toHaveAttribute("href", "/contatos");
    expect(link("Agenda")).toHaveAttribute("href", "/agenda");
    expect(link("Stats for nerds")).toHaveAttribute("href", "/stats");
    expect(link("Criar quadro personalizado")).toHaveAttribute("href", "/quadros/novo");
    expect(within(nav).getByText("ana@empresa.com.br")).toBeInTheDocument();
    expect(within(nav).getByText("Somente leitura")).toBeInTheDocument();
  });

  it("makes the icon-only links 44 px with a name and tooltip", () => {
    const nav = renderSidebar();
    for (const name of ["Configurações", "Criar quadro personalizado"]) {
      const link = within(nav).getByRole("link", { name });
      expect(link).toHaveAttribute("title", name);
      expect(link).toHaveClass("size-11");
    }
    // Stats for nerds: the black tooltip, below the button, shown on hover and focus.
    const stats = within(nav).getByRole("link", { name: "Stats for nerds" });
    expect(stats).toHaveClass("size-11");
    const tooltip = document.getElementById(stats.getAttribute("aria-describedby")!);
    expect(tooltip).toHaveAttribute("role", "tooltip");
    expect(tooltip).toHaveTextContent("Stats for nerds");
    expect(tooltip).toHaveClass("top-full");
  });

  it.each([
    ["/quadro", ["Quadro"]],
    ["/quadro/ignorados", ["Quadro"]],
    ["/conversa/t1", ["Quadro"]],
    ["/contatos", ["Contatos"]],
    ["/configuracoes", ["Configurações"]],
    ["/stats", ["Stats for nerds"]],
    ["/agenda", ["Agenda"]],
    ["/quadros/b2", ["Contratação"]],
    ["/quadros/novo", ["Novo quadro"]],
  ])("on %s marks %o as the current page, and nothing else", (pathname, expected) => {
    const nav = renderSidebar({ pathname, boards });
    expect(currentLinks(nav)).toEqual(expected);
  });

  it("shows the active item with the orange bar and bold text (PRD req. 66)", () => {
    const nav = renderSidebar({ pathname: "/contatos" });
    const active = within(nav).getByRole("link", { name: "Contatos" });
    expect(active).toHaveClass("font-bold");
    expect(active.querySelector(".bg-secondary")).not.toBeNull();
    const inactive = within(nav).getByRole("link", { name: "Quadro" });
    expect(inactive).not.toHaveClass("font-bold");
    expect(inactive.querySelector(".bg-secondary")).toBeNull();
  });

  it("turns the Stats button lime on Stats (PRD 0002 §4.5)", () => {
    let nav = renderSidebar({ pathname: "/stats" });
    expect(within(nav).getByRole("link", { name: "Stats for nerds" })).toHaveClass("bg-primary");
    cleanup();
    nav = renderSidebar({ pathname: "/agenda" });
    expect(within(nav).getByRole("link", { name: "Stats for nerds" })).not.toHaveClass(
      "bg-primary",
    );
  });

  it("is 280 px wide beside the content", () => {
    expect(renderSidebar()).toHaveClass("nav:w-[280px]");
  });

  it("turns the gear lime on Settings", () => {
    const nav = renderSidebar({ pathname: "/configuracoes" });
    expect(within(nav).getByRole("link", { name: "Configurações" })).toHaveClass("bg-primary");
  });

  it("marks nothing while the path is unknown (prerendered fallback)", () => {
    const nav = renderSidebar({ pathname: null, boards });
    expect(currentLinks(nav)).toEqual([]);
  });

  it("shows a placeholder, not a made-up address, while the inbox loads", () => {
    const nav = renderSidebar({ email: null });
    expect(within(nav).getByText("Caixa conectada")).toBeInTheDocument();
    expect(within(nav).queryByText(/@/)).toBeNull();
    expect(nav.querySelector(".animate-pulse")).toHaveAttribute("aria-hidden", "true");
  });

  it("lists custom boards, or the hint when there are none", () => {
    let nav = renderSidebar({ boards });
    expect(within(nav).getByRole("link", { name: "Mudança de janeiro" })).toHaveAttribute(
      "href",
      "/quadros/b1",
    );
    expect(within(nav).queryByText(/Crie um quadro para um objetivo/)).toBeNull();

    document.body.innerHTML = "";
    nav = renderSidebar({ boards: [] });
    expect(within(nav).getByText(/Crie um quadro para um objetivo/)).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    renderSidebar({ pathname: "/quadros/b1", boards });
    await expectNoAxeViolations(document.body);
  });
});

describe("sync status in the sidebar", () => {
  const sync: SyncStatusData = {
    account: "ACTIVE",
    syncState: "IDLE",
    firstSyncDone: true,
    lastSyncedAt: null,
    lastSyncError: null,
    timeZone: "America/Sao_Paulo",
  };

  it("shows on other pages and leaves the board's header to show it (6.3)", () => {
    const { unmount } = render(
      <SidebarView pathname="/contatos" email="a@b.com" boards={[]} sync={sync} />,
    );
    expect(screen.getByRole("status", { name: "Status da sincronização" })).toBeInTheDocument();
    unmount();
    render(<SidebarView pathname="/quadro" email="a@b.com" boards={[]} sync={sync} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe('"Sugerir quadros" in the sidebar (PRD 0008 req. 1–4)', () => {
  const actions: SuggestionActions = {
    request: vi.fn(async () => ({
      state: "ready" as const,
      batchId: "0193c0de-0000-7000-8000-000000000001",
      cards: [
        { id: "s1", name: "Renovação Northwind", reason: "Proposta: 3 post-its", position: 1 },
      ],
    })),
    poll: vi.fn(),
    seen: vi.fn(async () => {}),
    accept: vi.fn(),
    dismiss: vi.fn(),
    undo: vi.fn(),
  };
  const renderWith = (props: Partial<SidebarViewProps>) =>
    render(
      <ToastProvider>
        <SidebarView pathname="/quadro" email="a@b.com" boards={[]} sync={null} {...props} />
      </ToastProvider>,
    );

  it("is hidden without a working AI connection; the + stays", () => {
    renderWith({ canSuggest: false, suggestions: actions });
    expect(screen.queryByText("Sugerir quadros")).toBeNull();
    expect(screen.getByRole("link", { name: "Criar quadro personalizado" })).toBeInTheDocument();
  });

  it("sits below the hint when there are no boards, and below the last board otherwise", () => {
    renderWith({ canSuggest: true, suggestions: actions });
    const hint = screen.getByText(/Crie um quadro para um objetivo/);
    const button = screen.getByRole("button", { name: "Sugerir quadros IA" });
    expect(hint.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    renderWith({ canSuggest: true, suggestions: actions, boards });
    const last = screen.getByRole("link", { name: "Contratação" });
    const after = screen.getByRole("button", { name: "Sugerir quadros IA" });
    expect(last.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["/contatos", "/quadro/ignorados", "/quadros/b1"])(
    "is a link to the board with the panel open on %s",
    (pathname) => {
      renderWith({ pathname, canSuggest: true, suggestions: actions, boards });
      expect(screen.getByRole("link", { name: "Sugerir quadros IA" })).toHaveAttribute(
        "href",
        "/quadro?sugerir=1",
      );
      expect(screen.queryByRole("button", { name: "Sugerir quadros IA" })).toBeNull();
    },
  );

  it("is a link while the path is unknown (prerendered fallback)", () => {
    renderWith({ pathname: null, canSuggest: true, suggestions: actions });
    expect(screen.getByRole("link", { name: "Sugerir quadros IA" })).toBeInTheDocument();
  });

  it("has no axe violations with the panel open", async () => {
    renderWith({ canSuggest: true, suggestions: actions, boards });
    await userEvent.click(screen.getByRole("button", { name: "Sugerir quadros IA" }));
    await screen.findByText("Renovação Northwind");
    await expectNoAxeViolations(document.body);
  });

  it.each([true, false])(
    "is locked when the feature is off, with or without an AI connection (D244; canSuggest %s)",
    async (canSuggest) => {
      renderWith({ canSuggest, suggestLocked: true, suggestions: actions, supportEmail: null });
      const locked = screen.getByRole("button", {
        name: "Sugerir quadros, bloqueado: desativado na sua conta",
      });
      expect(screen.queryByRole("button", { name: "Sugerir quadros IA" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Sugerir quadros IA" })).toBeNull();
      await userEvent.click(locked);
      expect(actions.request).not.toHaveBeenCalled();
      expect(screen.getByText(/A sugestão de quadros está desativada/)).toBeInTheDocument();
      await expectNoAxeViolations(document.body);
    },
  );
});
