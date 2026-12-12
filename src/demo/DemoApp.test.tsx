import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../tests/axe";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/demo/quadro",
}));
// The real screens import their server actions; the demo never calls them.
vi.mock("@/app/entrar/actions", () => ({ signInWithGoogle: vi.fn() }));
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
});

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
    expect(localStorage.getItem("pinbox-demo-v1")).toContain('"DONE"');

    // A new visit reads the saved changes.
    resetForTests(new Date());
    expect(Object.values(getState().notes)).toContainEqual(
      expect.objectContaining({ status: "DONE" }),
    );

    main = screen.getByRole("main");
    await user.click(within(main).getByRole("button", { name: demoCopy.reset }));
    expect(getState().notes).toEqual({});
    expect(localStorage.getItem("pinbox-demo-v1")).not.toContain('"DONE"');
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
});
