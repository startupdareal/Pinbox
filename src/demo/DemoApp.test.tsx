import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../tests/axe";

const push = vi.fn();
const replace = vi.fn();
let pathname = "/demo/quadro";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => pathname,
}));
// The real screens import their server actions; the demo never calls them.
vi.mock("@/app/entrar/actions", () => ({ signInWithGoogle: vi.fn() }));
vi.mock("@/app/(app)/quadro/suggest-actions", () => ({
  requestBoardSuggestions: vi.fn(),
  acceptBoardSuggestion: vi.fn(),
  dismissBoardSuggestion: vi.fn(),
  undoBoardSuggestion: vi.fn(),
}));
vi.mock("@/app/(app)/agenda/actions", () => ({
  hideAgendaEvent: vi.fn(),
  undoHideAgendaEvent: vi.fn(),
}));

const { DemoApp } = await import("./DemoApp");
const { demoCopy } = await import("./copy");
const { getState, resetForTests } = await import("./store");

async function open(path: string[]) {
  const params = Promise.resolve({ path });
  await act(async () => {
    render(
      <Suspense fallback={<p>{demoCopy.loading}</p>}>
        <DemoApp params={params} />
      </Suspense>,
    );
  });
  return screen.getByRole("main");
}

beforeEach(() => resetForTests(new Date()));
afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  pathname = "/demo/quadro";
  window.history.replaceState(null, "", "/");
});

/** Puts the browser on a /demo address, so the app's links take the /demo prefix. */
function visit(path: string) {
  pathname = path.split("?")[0];
  window.history.replaceState(null, "", path);
}

describe("DemoApp", () => {
  it("shows the board with the demo banner, and has no axe violations", async () => {
    const main = await open(["quadro"]);
    expect(within(main).getByRole("heading", { level: 1, name: "Seu quadro" })).toBeVisible();
    const banner = within(main).getByRole("complementary", { name: demoCopy.label });
    expect(banner).toHaveTextContent("fictícios");
    expect(within(banner).getByRole("link", { name: demoCopy.signIn })).toHaveAttribute(
      "href",
      "/entrar",
    );
    expect(screen.getByRole("navigation", { name: /./ })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it("keeps a resolved note after the page is opened again, until Restaurar demo", async () => {
    const user = userEvent.setup();
    let main = await open(["quadro"]);
    const [check] = within(main).getAllByRole("button", { name: "Marcar como resolvido" });
    await user.click(check);
    await vi.waitFor(() =>
      expect(Object.values(getState().notes)).toContainEqual(
        expect.objectContaining({ status: "DONE" }),
      ),
    );
    expect(localStorage.getItem("pinbox-demo-v2")).toContain('"DONE"');

    // A new visit reads the saved changes.
    resetForTests(new Date());
    expect(Object.values(getState().notes)).toContainEqual(
      expect.objectContaining({ status: "DONE" }),
    );

    main = screen.getByRole("main");
    await user.click(within(main).getByRole("button", { name: demoCopy.reset }));
    expect(getState().notes).toEqual({});
    expect(localStorage.getItem("pinbox-demo-v2")).not.toContain('"DONE"');
    expect(push).toHaveBeenCalledWith("/quadro");
  });

  it("opens every screen of the app", async () => {
    for (const [path, heading] of [
      [["quadro", "ignorados"], "Ignorados"],
      [["contatos"], "Contatos"],
      [["agenda"], "Agenda"],
      [["stats"], "Stats for nerds"],
      [["quadros", "novo"], "O que estamos organizando aqui?"],
      [["configuracoes"], "Configurações"],
      [["nao-existe"], demoCopy.notFoundTitle],
    ] as const) {
      const main = await open([...path]);
      expect(within(main).getAllByRole("heading", { name: heading }).length).toBeGreaterThan(0);
      document.body.innerHTML = "";
    }
  });

  it("shows Indicadores in the admin frame, on made-up numbers, with demo links", async () => {
    visit("/demo/admin");
    const main = await open(["admin"]);
    expect(within(main).getByRole("heading", { level: 1, name: "Indicadores" })).toBeVisible();
    expect(within(main).getByRole("complementary", { name: demoCopy.label })).toHaveTextContent(
      demoCopy.adminText,
    );
    const nav = screen.getByRole("navigation", { name: "Administração" });
    expect(within(nav).getByRole("link", { name: "Indicadores" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Indicadores" })).toHaveAttribute(
      "href",
      "/demo/admin",
    );
    expect(within(nav).getByRole("link", { name: "Usuários" })).toHaveAttribute(
      "href",
      "/demo/admin/usuarios",
    );
    expect(within(nav).getByRole("link", { name: "Voltar ao app" })).toHaveAttribute(
      "href",
      "/demo/quadro",
    );
    expect(within(nav).getByText("Ana Ribeiro")).toBeInTheDocument();
    // The app's own sidebar isn't there: this is the staff area's frame.
    expect(screen.queryByRole("link", { name: /Seu quadro/ })).not.toBeInTheDocument();
    await vi.waitFor(() =>
      expect(document.title).toBe("Indicadores · Admin · Demonstração · Pinbox"),
    );
    await expectNoAxeViolations(document.body);
  });

  it("follows ?periodo= on Indicadores", async () => {
    visit("/demo/admin?periodo=90");
    const main = await open(["admin"]);
    expect(within(main).getByRole("radio", { name: "90 dias" })).toBeChecked();
    expect(within(main).getByText("permitiram o Gmail em 90 dias")).toBeInTheDocument();
  });

  it("lists made-up accounts on Usuários, opens one, and Restaurar demo stays on the page", async () => {
    const user = userEvent.setup();
    visit("/demo/admin/usuarios");
    const main = await open(["admin", "usuarios"]);
    expect(within(main).getByRole("heading", { level: 1, name: "Usuários" })).toBeVisible();
    const table = within(main).getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(26); // header + 25
    expect(within(table).getAllByText(/@example\.(com|org|net)$/).length).toBeGreaterThan(10);

    const [details] = within(table).getAllByRole("button", { name: /^Ver detalhes de / });
    await user.click(details);
    expect(window.location.search).toMatch(/^\?usuario=[0-9a-f-]{36}$/);
    await expectNoAxeViolations(main);

    await user.click(within(main).getByRole("button", { name: demoCopy.reset }));
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Sugerir quadros in the demo (PRD 0008 D211)", () => {
  it("suggests boards from the made-up post-its; Criar adds one with Desfazer", async () => {
    const user = userEvent.setup();
    visit("/demo/quadro");
    await open(["quadro"]);
    const nav = screen.getByRole("navigation", { name: /./ });
    await user.click(within(nav).getByRole("button", { name: "Sugerir quadros IA" }));
    expect(within(nav).getByText("Procurando temas nos seus post-its…")).toBeInTheDocument();
    const create = await within(nav).findByRole(
      "button",
      { name: "Criar o quadro Renovação Northwind" },
      { timeout: 3_000 },
    );
    await user.click(create);
    expect(await within(nav).findByRole("link", { name: "Renovação Northwind" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/demo\/quadros\//),
    );
    expect(screen.getByText('Quadro "Renovação Northwind" criado.')).toBeInTheDocument();
    expect(
      within(nav).getByRole("button", { name: "Criar o quadro Fischer Design" }),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Desfazer" }));
    await vi.waitFor(() =>
      expect(within(nav).queryByRole("link", { name: "Renovação Northwind" })).toBeNull(),
    );
    expect(getState().suggestions[0]).toMatchObject({ status: "DISMISSED" });
  });

  it("shows the section in Stats, with the older made-up suggestions", async () => {
    visit("/demo/stats");
    await open(["stats"]);
    const section = await screen.findByRole("region", { name: "Quadros sugeridos pela IA" });
    expect(section).toHaveTextContent("Taxa de aceitação50,0%1 de 2 respondidas viraram quadro");
    const table = within(section).getByRole("table", { name: "Sugestões mais recentes" });
    expect(within(table).getByRole("rowheader", { name: "Viagem a Lisboa" })).toBeInTheDocument();
  });

  it("is a link to the board elsewhere in the demo", async () => {
    visit("/demo/contatos");
    await open(["contatos"]);
    const nav = screen.getByRole("navigation", { name: /./ });
    expect(within(nav).getByRole("link", { name: "Sugerir quadros IA" })).toHaveAttribute(
      "href",
      "/demo/quadro?sugerir=1",
    );
  });

  it("loads a save from before suggestions, and Restaurar demo clears them", async () => {
    const saved = { ...getState(), suggestions: undefined };
    localStorage.setItem("pinbox-demo-v2", JSON.stringify(saved));
    resetForTests(new Date());
    expect(getState().suggestions).toEqual([]);

    const user = userEvent.setup();
    visit("/demo/quadro");
    await open(["quadro"]);
    const nav = screen.getByRole("navigation", { name: /./ });
    await user.click(within(nav).getByRole("button", { name: "Sugerir quadros IA" }));
    await user.click(
      await within(nav).findByRole(
        "button",
        { name: "Agora não: dispensar a sugestão Renovação Northwind" },
        { timeout: 3_000 },
      ),
    );
    expect(getState().suggestions).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: demoCopy.reset }));
    expect(getState().suggestions).toEqual([]);
  });
});

describe("/demo-free: both features off (PRD 0010)", () => {
  it("locks the waiting post-its and Sugerir quadros, and links to the team area", async () => {
    visit("/demo-free/quadro?filtro=aguardando");
    const main = await open(["quadro"]);
    const banner = within(main).getByRole("complementary", { name: demoCopy.freeLabel });
    expect(within(banner).getByRole("link", { name: demoCopy.freeAdmin })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/demo-free\/admin\/usuarios\?usuario=/),
    );
    expect(
      within(main).getAllByRole("note", { name: "Cobrança de resposta desativada" }).length,
    ).toBeGreaterThan(0);
    expect(within(main).queryByRole("button", { name: /^Cobrar resposta/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Sugerir quadros, bloqueado: desativado na sua conta" }),
    ).toBeInTheDocument();
    expect(within(main).getAllByRole("link", { name: "Assine agora" })[0]).toHaveAttribute(
      "href",
      "/demo-free/assinar",
    );
    // Its own saved state: /demo stays as it was.
    expect(localStorage.getItem("pinbox-demo-v2")).toBeNull();
    await expectNoAxeViolations(document.body);
  });

  it("lists the visitor's account first in the team area; a switch there unlocks the app", async () => {
    const user = userEvent.setup();
    visit("/demo-free/admin/usuarios?usuario=0193d000-0000-4000-a000-00000000f0ce");
    const main = await open(["admin", "usuarios"]);
    const table = within(main).getByRole("table");
    const [first] = within(table).getAllByRole("rowheader");
    expect(first).toHaveTextContent("Você");
    expect(
      within(first).getByRole("img", {
        name: "cobrança de resposta e sugestão de quadros desativadas",
      }),
    ).toBeInTheDocument();
    const drawer = await screen.findByRole("dialog", { name: "Você" });
    await user.click(await within(drawer).findByRole("switch", { name: "Cobrança de resposta" }));
    expect(
      await screen.findByText(
        "Cobrança de resposta ativada para Você. Registrado no log de acesso.",
      ),
    ).toBeInTheDocument();
    expect(getState().accountFeatures).toMatchObject({
      "0193d000-0000-4000-a000-00000000f0ce": ["BOARD_SUGGESTIONS"],
    });
  });

  it("leaves /demo with everything on and no visitor account", async () => {
    visit("/demo/admin/usuarios?q=voce");
    const main = await open(["admin", "usuarios"]);
    expect(within(main).queryByText("voce@suaempresa.com.br")).toBeNull();
  });
});
