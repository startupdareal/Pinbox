import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { ConversationNudge } = await import("./ConversationNudge");
const { ToastProvider } = await import("../ui/Toast");

const target = {
  id: "0193a1b2-0000-7000-8000-0000000000aa",
  title: "Proposta para a Northwind",
  gmailUrl: "https://mail.google.com/mail/u/0/#all/abc",
};

function show(due = true, locked?: { supportEmail: string | null }) {
  const actions = {
    write: vi.fn(async () => ({ ok: true as const, text: "Oi, Tomás!" })),
    offChannel: vi.fn(async () => ({ ok: true as const, nudgeId: "u1", businessDays: 5 })),
    undoOffChannel: vi.fn(async () => ({ ok: true })),
  };
  const { container } = render(
    <ToastProvider>
      <ConversationNudge
        target={target}
        due={due}
        actions={actions}
        locked={locked !== undefined}
        supportEmail={locked?.supportEmail ?? null}
      />
    </ToastProvider>,
  );
  return Object.assign(actions, { container });
}

describe("ConversationNudge (PRD 0005 req. 31)", () => {
  it("is black when due, gray while waiting", () => {
    show(true);
    expect(screen.getByRole("button", { name: /^Cobrar resposta/ })).toHaveClass("bg-black");
  });

  it("opens the same dialog and restarts the wait from here", async () => {
    const actions = show(false);
    const button = screen.getByRole("button", {
      name: "Cobrar resposta: Proposta para a Northwind",
    });
    expect(button).toHaveClass("bg-gray-400");
    await userEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Cobrar resposta" });
    expect(await within(dialog).findByText("Oi, Tomás!")).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Já cobrei por outro canal" }),
    );
    expect(actions.offChannel).toHaveBeenCalledWith(target.id);
    expect(
      await screen.findByText("Prazo reiniciado. A gente avisa de novo em 5 dias úteis."),
    ).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("has no axe violations, closed and with the dialog open (task 8.1)", async () => {
    const { container } = show(true);
    await expectNoAxeViolations(container);
    await userEvent.click(screen.getByRole("button", { name: /^Cobrar resposta/ }));
    await screen.findByText("Oi, Tomás!");
    await expectNoAxeViolations(document.body);
  });

  it("is locked when the feature is off: no dialog, the snackbar says why (PRD 0010 req. 11)", async () => {
    const actions = show(true, { supportEmail: "ajuda@pinbox.app" });
    const button = screen.getByRole("button", {
      name: "Cobrar resposta, bloqueado: desativado na sua conta",
    });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveClass("bg-gray-400", "text-[#595959]");
    expect(button).toHaveTextContent("Cobrar");
    await userEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(actions.write).not.toHaveBeenCalled();
    expect(
      screen.getByText("A cobrança de resposta está desativada na sua conta."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "suporte" })).toHaveAttribute(
      "href",
      "mailto:ajuda@pinbox.app",
    );
    await expectNoAxeViolations(actions.container);
  });
});
