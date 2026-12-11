import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { BoardActions } = await import("./BoardActions");

const GOAL = "Acompanhar a mudança de apartamento em janeiro";
const ok = { ok: true } as const;

function setup(overrides: Partial<Parameters<typeof BoardActions>[0]["actions"]> = {}) {
  const actions = {
    editGoal: vi.fn().mockResolvedValue(ok),
    rename: vi.fn().mockResolvedValue(ok),
    remove: vi.fn().mockResolvedValue(ok),
    ...overrides,
  };
  const view = render(<BoardActions boardId="b1" name="Mudança" goal={GOAL} actions={actions} />);
  return { actions, ...view };
}

const dialog = () => screen.getByRole("dialog");
const openMenuItem = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: "Mais ações do quadro" }));
  await userEvent.click(screen.getByRole("menuitem", { name }));
};

beforeEach(() => refresh.mockClear());

describe("BoardActions (PRD req. 46, 49; D5)", () => {
  it("edits the goal and shows the rebuild", async () => {
    const { actions, container } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Editar objetivo" }));
    const box = within(dialog()).getByRole("textbox", { name: "Objetivo" });
    expect(box).toHaveValue(GOAL);
    expect(dialog()).toHaveAccessibleDescription(/procurar de novo/);
    await expectNoAxeViolations(container);
    await userEvent.clear(box);
    await userEvent.type(box, "Mudança e reforma do apê");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Salvar e remontar" }));
    expect(actions.editGoal).toHaveBeenCalledWith("b1", "Mudança e reforma do apê");
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("checks the goal before calling the server", async () => {
    const { actions } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Editar objetivo" }));
    const box = within(dialog()).getByRole("textbox", { name: "Objetivo" });
    await userEvent.clear(box);
    await userEvent.type(box, "curto");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Salvar e remontar" }));
    expect(box).toHaveAccessibleDescription(/Escreva pelo menos 10 caracteres\./);
    expect(actions.editGoal).not.toHaveBeenCalled();
  });

  it("renames, and shows the server's error", async () => {
    const { actions } = setup({
      rename: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, reason: "not_found" })
        .mockResolvedValue(ok),
    });
    await openMenuItem("Renomear");
    const field = within(dialog()).getByRole("textbox", { name: "Nome do quadro" });
    expect(field).toHaveValue("Mudança");
    await userEvent.clear(field);
    await userEvent.type(field, "Meu apê");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Salvar nome" }));
    expect(field).toHaveAccessibleDescription("Este quadro não existe mais.");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Salvar nome" }));
    expect(actions.rename).toHaveBeenLastCalledWith("b1", "Meu apê");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses an empty name", async () => {
    const { actions } = setup();
    await openMenuItem("Renomear");
    await userEvent.clear(within(dialog()).getByRole("textbox", { name: "Nome do quadro" }));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Salvar nome" }));
    expect(within(dialog()).getByText("Dê um nome ao quadro.")).toBeInTheDocument();
    expect(actions.rename).not.toHaveBeenCalled();
  });

  it("asks before deleting, saying the notes stay on the main board", async () => {
    const { actions } = setup();
    await openMenuItem("Excluir quadro");
    expect(dialog()).toHaveAccessibleName("Excluir o quadro “Mudança”?");
    expect(dialog()).toHaveAccessibleDescription(/continuam no seu quadro principal/);
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancelar" }));
    expect(actions.remove).not.toHaveBeenCalled();

    await openMenuItem("Excluir quadro");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Excluir quadro" }));
    expect(actions.remove).toHaveBeenCalledWith("b1");
  });

  it("says so when deleting fails", async () => {
    setup({ remove: vi.fn().mockRejectedValue(new Error("offline")) });
    await openMenuItem("Excluir quadro");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Excluir quadro" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível salvar.");
  });
});
