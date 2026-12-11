import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { AccountSection, initialsFor, type DisconnectAction } from "./AccountSection";

function setup(
  action: DisconnectAction = async () => ({ ok: false }),
  status: "ACTIVE" | "NEEDS_RECONNECT" = "ACTIVE",
) {
  const disconnectAction = vi.fn(action);
  const view = render(
    <AccountSection
      email="voce@suaempresa.com.br"
      status={status}
      disconnectAction={disconnectAction}
    />,
  );
  return { disconnectAction, view, user: userEvent.setup() };
}

describe("AccountSection (task 10.2)", () => {
  it("shows the Gmail address and the read-only connection", async () => {
    const { view } = setup();
    const section = screen.getByRole("region", { name: "Conta" });
    expect(section).toHaveTextContent("voce@suaempresa.com.br");
    expect(section).toHaveTextContent("Conectado com Google · somente leitura (gmail.readonly)");
    expect(within(section).getByText("VO")).toHaveAttribute("aria-hidden", "true");
    await expectNoAxeViolations(view.container);
  });

  it("says when Google asked to sign in again", () => {
    setup(undefined, "NEEDS_RECONNECT");
    expect(screen.getByRole("region", { name: "Conta" })).toHaveTextContent(
      "O Google pediu para você entrar de novo",
    );
  });

  it("asks before disconnecting, and Cancelar does nothing", async () => {
    const { disconnectAction, user } = setup();
    await user.click(screen.getByRole("button", { name: "Desconectar Gmail" }));
    const dialog = screen.getByRole("dialog", { name: "Desconectar o Gmail?" });
    expect(dialog).toHaveTextContent("apaga agora os post-its, resumos, contatos e quadros");
    expect(dialog).toHaveTextContent("nada muda no seu Gmail");
    await expectNoAxeViolations(dialog);
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(disconnectAction).not.toHaveBeenCalled();
  });

  it("disconnects on confirmation and explains a failure", async () => {
    const { disconnectAction, user } = setup();
    await user.click(screen.getByRole("button", { name: "Desconectar Gmail" }));
    await user.click(screen.getByRole("button", { name: "Desconectar e apagar" }));
    expect(disconnectAction).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível desconectar. Tente de novo.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("treats a network failure like a refused disconnect", async () => {
    const { user } = setup(async () => {
      throw new Error("offline");
    });
    await user.click(screen.getByRole("button", { name: "Desconectar Gmail" }));
    await user.click(screen.getByRole("button", { name: "Desconectar e apagar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível desconectar.");
  });
});

describe("initialsFor", () => {
  it("takes two letters from the address", () => {
    expect(initialsFor("voce@x.com")).toBe("VO");
    expect(initialsFor("a.b@x.com")).toBe("AB");
    expect(initialsFor("@x.com")).toBe("?");
  });
});
