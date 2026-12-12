import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { ConversationNudge } = await import("./ConversationNudge");
const { ToastProvider } = await import("../ui/Toast");

const target = {
  id: "0193a1b2-0000-7000-8000-0000000000aa",
  title: "Proposta para a Northwind",
  gmailUrl: "https://mail.google.com/mail/u/0/#all/abc",
};

function show(due = true) {
  const actions = {
    write: vi.fn(async () => ({ ok: true as const, text: "Oi, Tomás!" })),
    offChannel: vi.fn(async () => ({ ok: true as const, nudgeId: "u1", businessDays: 5 })),
    undoOffChannel: vi.fn(async () => ({ ok: true })),
  };
  render(
    <ToastProvider>
      <ConversationNudge target={target} due={due} actions={actions} />
    </ToastProvider>,
  );
  return actions;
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
});
