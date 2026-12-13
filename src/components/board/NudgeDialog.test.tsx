import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { NudgeDialog, type NudgeDialogProps } from "./NudgeDialog";

const target = {
  id: "0193a1b2-0000-7000-8000-0000000000aa",
  title: "Proposta revisada para a Northwind",
  gmailUrl: "https://mail.google.com/mail/?authuser=voce%40exemplo.com.br#all/abc",
};
const TEXT = "Oi, Tomás! Passando para saber se conseguiu ver a proposta que enviei no dia 03/12.";

function show(overrides: Partial<NudgeDialogProps> = {}) {
  const props = {
    note: target,
    onClose: vi.fn(),
    write: vi.fn(async () => ({ ok: true as const, text: TEXT })),
    onCopied: vi.fn(),
    onOffChannel: vi.fn(),
    openTab: vi.fn(),
    copyText: vi.fn(async () => {}),
    ...overrides,
  };
  const view = render(<NudgeDialog {...props} />);
  return { ...view, props };
}

const dialog = () => screen.getByRole("dialog", { name: "Cobrar resposta" });

describe("NudgeDialog (PRD 0005 req. 27)", () => {
  it("writes the text when it opens, then copies it and opens Gmail in one click", async () => {
    const { props, container } = show();
    expect(dialog()).toHaveAccessibleDescription(
      "Sobre Proposta revisada para a Northwind. Copie o texto, abra a conversa no Gmail e cole na resposta. O Pinbox não envia nada.",
    );
    const primary = within(dialog()).getByRole("button", { name: "Copiar e abrir no Gmail" });
    expect(within(dialog()).getByText("Escrevendo a cobrança…")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(props.write).toHaveBeenCalledWith(target.id);
    expect(await within(dialog()).findByText(TEXT)).toBeInTheDocument();
    expect(primary).not.toHaveAttribute("aria-disabled");
    await expectNoAxeViolations(container);

    await userEvent.click(primary);
    expect(props.copyText).toHaveBeenCalledWith(TEXT);
    expect(props.openTab).toHaveBeenCalledWith(target.gmailUrl);
    await waitFor(() => expect(props.onCopied).toHaveBeenCalled());
    expect(props.onClose).toHaveBeenCalled();
  });

  it("keeps the button off until the text is ready, but reachable by Tab (D116)", async () => {
    const { props } = show({ write: vi.fn(() => new Promise<never>(() => {})) });
    const primary = within(dialog()).getByRole("button", { name: "Copiar e abrir no Gmail" });
    expect(primary).toHaveAttribute("aria-disabled", "true");
    expect(primary).not.toHaveAttribute("disabled");
    await userEvent.click(primary);
    expect(props.copyText).not.toHaveBeenCalled();
    expect(props.openTab).not.toHaveBeenCalled();
  });

  it("asks to copy by hand when the clipboard refuses, with the tab already open", async () => {
    const { props } = show({ copyText: vi.fn(async () => Promise.reject(new Error("denied"))) });
    await within(dialog()).findByText(TEXT);
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Copiar e abrir no Gmail" }),
    );
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Copie o texto acima.");
    expect(props.openTab).toHaveBeenCalledWith(target.gmailUrl);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onCopied).not.toHaveBeenCalled();
  });

  it("has no axe violations while writing and after a failure (task 8.1)", async () => {
    const loading = show({ write: vi.fn(() => new Promise<never>(() => {})) });
    await expectNoAxeViolations(loading.container);
    loading.unmount();
    const failed = show({ write: vi.fn(async () => ({ ok: false as const })) });
    await within(dialog()).findByRole("button", { name: "Abrir no Gmail" });
    await expectNoAxeViolations(failed.container);
  });

  it("offers Abrir no Gmail when the text can't be written", async () => {
    const { props } = show({ write: vi.fn(async () => ({ ok: false as const })) });
    expect(
      await within(dialog()).findByText("Não foi possível escrever a cobrança agora"),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Abrir no Gmail" }));
    expect(props.openTab).toHaveBeenCalledWith(target.gmailUrl);
    expect(props.copyText).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("records a follow-up made elsewhere", async () => {
    const { props } = show();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Já cobrei por outro canal" }),
    );
    expect(props.onOffChannel).toHaveBeenCalledWith(target.id);
    expect(props.onClose).toHaveBeenCalled();
  });
});
