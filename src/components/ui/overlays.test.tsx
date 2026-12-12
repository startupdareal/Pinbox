import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Menu } from "./Menu";
import { ToastProvider, useToast } from "./Toast";

describe("Dialog", () => {
  function Harness({ onClose = () => {} }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Desconectar Gmail</Button>
        <Dialog
          open={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          title="Desconectar o Gmail?"
          description="O Pinbox para de sincronizar e apaga os dados dos seus e-mails."
          footer={<Button onClick={() => setOpen(false)}>Cancelar</Button>}
        />
      </>
    );
  }

  it("opens as a modal named by its title and described by its text", async () => {
    render(<Harness />);
    const dialog = document.querySelector("dialog")!;
    expect(dialog.open).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Desconectar Gmail" }));

    expect(dialog.open).toBe(true);
    expect(dialog).toHaveAccessibleName("Desconectar o Gmail?");
    expect(dialog).toHaveAccessibleDescription(
      "O Pinbox para de sincronizar e apaga os dados dos seus e-mails.",
    );
  });

  it("closes from the close button and reports it", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Desconectar Gmail" }));

    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));

    expect(onClose).toHaveBeenCalled();
    expect(document.querySelector("dialog")!.open).toBe(false);
  });

  it("reports a native close, such as Esc", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Desconectar Gmail" }));

    // Browsers close the dialog on Esc and fire "close"; jsdom can't, so fire it directly.
    act(() => document.querySelector("dialog")!.close());

    expect(onClose).toHaveBeenCalled();
  });

  it("closes on a backdrop click but not on a click inside", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Desconectar Gmail" }));

    await userEvent.click(screen.getByText("Desconectar o Gmail?"));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(document.querySelector("dialog")!);
    expect(onClose).toHaveBeenCalled();
  });

  it("has no axe violations when open", async () => {
    const { container } = render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Desconectar Gmail" }));
    await expectNoAxeViolations(container);
  });
});

describe("Menu", () => {
  function setup() {
    const done = vi.fn();
    const notImportant = vi.fn();
    render(
      <div>
        <Menu
          label="Mais ações"
          items={[
            { label: "Concluído", onSelect: done },
            { label: "Não é importante", onSelect: notImportant },
          ]}
        />
        <button type="button">Fora do menu</button>
      </div>,
    );
    const trigger = screen.getByRole("button", { name: "Mais ações" });
    return { trigger, done, notImportant, user: userEvent.setup() };
  }

  it("announces itself as a closed menu button", () => {
    const { trigger } = setup();
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens on click with focus on the first item", async () => {
    const { trigger, user } = setup();
    await user.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menu", { name: "Mais ações" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Concluído" })).toHaveFocus();
  });

  it("moves with the arrow keys, wraps, and supports Home/End", async () => {
    const { trigger, user } = setup();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Concluído" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Não é importante" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Concluído" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Não é importante" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("menuitem", { name: "Concluído" })).toHaveFocus();
  });

  it("opens on the last item with ArrowUp", async () => {
    const { trigger, user } = setup();
    trigger.focus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Não é importante" })).toHaveFocus();
  });

  it("closes on Esc and returns focus to the button", async () => {
    const { trigger, user } = setup();
    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("runs the chosen action, closes, and refocuses the button", async () => {
    const { trigger, done, notImportant, user } = setup();
    await user.click(trigger);
    await user.keyboard("{ArrowDown}{Enter}");

    expect(notImportant).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    const { trigger, user } = setup();
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Fora do menu" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("has no axe violations, closed and open", async () => {
    const { trigger, user } = setup();
    await expectNoAxeViolations(document.body);
    await user.click(trigger);
    await expectNoAxeViolations(document.body);
  });
});

describe("Toast", () => {
  afterEach(() => vi.useRealTimers());

  function ShowButton({ withAction }: { withAction?: () => void }) {
    const { show } = useToast();
    return (
      <Button
        onClick={() =>
          show(
            withAction
              ? { message: "Post-it concluído", action: { label: "Desfazer", onClick: withAction } }
              : { message: "Salvo" },
          )
        }
      >
        Salvar
      </Button>
    );
  }

  it("announces the message in a live status region", async () => {
    render(
      <ToastProvider>
        <ShowButton />
      </ToastProvider>,
    );
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(region).toHaveTextContent("Salvo");
  });

  // With fake timers, user-event waits on timers that never fire; fireEvent doesn't wait.
  it("hides itself after 3 seconds (D45)", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ShowButton />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByText("Salvo")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(2900));
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("Salvo")).not.toBeInTheDocument();
  });

  it("runs the action and closes", async () => {
    const undo = vi.fn();
    render(
      <ToastProvider>
        <ShowButton withAction={undo} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await userEvent.click(screen.getByRole("button", { name: "Desfazer" }));

    expect(undo).toHaveBeenCalledOnce();
    expect(screen.queryByText("Post-it concluído")).not.toBeInTheDocument();
  });

  it("pauses while the pointer is over it", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ShowButton />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    fireEvent.mouseEnter(screen.getByText("Salvo").closest(".surface-dark")!);

    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByText("Salvo")).toBeInTheDocument();
  });

  it("sits at the top center, and shows the two-line hourglass variant (PRD 0002 req. 14)", async () => {
    function Resolve() {
      const { show } = useToast();
      return (
        <Button
          onClick={() =>
            show({
              message: "Resolvido! Você economizou 45 s com este post-it.",
              detail: "900 caracteres da conversa viraram um card de 120. Movido para Resolvidos.",
              icon: "hourglass",
              action: { label: "Desfazer", onClick: () => {} },
            })
          }
        >
          Resolver
        </Button>
      );
    }
    const { container } = render(
      <ToastProvider>
        <Resolve />
      </ToastProvider>,
    );
    expect(screen.getByRole("status")).toHaveClass("top-6");
    await userEvent.click(screen.getByRole("button", { name: "Resolver" }));
    const title = screen.getByText("Resolvido! Você economizou 45 s com este post-it.");
    expect(title).toHaveClass("font-bold");
    expect(screen.getByText(/^900 caracteres/)).toHaveClass("text-gray-700");
    const toast = title.closest(".surface-dark")!;
    expect(toast.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Desfazer" })).toHaveClass(
      "uppercase",
      "text-primary",
    );
    await expectNoAxeViolations(container);
  });

  it("explains a missing provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<ShowButton />)).toThrow("useToast must be used inside <ToastProvider>.");
  });
});
