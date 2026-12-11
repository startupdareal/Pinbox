import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ToastProvider } from "../ui/Toast";
import { NoteKindsSection, type NoteKindValues } from "./NoteKindsSection";
import type { SaveSettingsAction } from "./useAutosave";

const defaults: NoteKindValues = {
  showNeedsReply: true,
  showNeedsAction: true,
  showDeadlines: true,
  showGoodToKnow: true,
  showNewsletters: false,
};

function setup(result = { ok: true }) {
  const saveAction = vi.fn<SaveSettingsAction>(async () => result);
  const view = render(
    <ToastProvider>
      <NoteKindsSection values={defaults} saveAction={saveAction} />
    </ToastProvider>,
  );
  const section = screen.getByRole("region", { name: "O que vira post-it" });
  return { saveAction, section, view, user: userEvent.setup() };
}

describe("NoteKindsSection (task 10.3)", () => {
  it("has the design's five switches, newsletters off by default", async () => {
    const { section, view } = setup();
    expect(section).toHaveTextContent("Desligue um tipo e esses e-mails vão para Ignorados");
    const switches = within(section).getAllByRole("switch");
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual([
      "true",
      "true",
      "true",
      "true",
      "false",
    ]);
    expect(
      within(section).getByRole("switch", { name: "Newsletters e promoções" }),
    ).toHaveAccessibleDescription(/Ligue para vê-las no quadro/);
    for (const name of ["Precisa responder", "Precisa de ação", "Prazos", "Para saber"]) {
      expect(within(section).getByRole("switch", { name })).toBeInTheDocument();
    }
    await expectNoAxeViolations(view.container);
  });

  it("saves just the switch that changed", async () => {
    const { saveAction, section, user } = setup();
    await user.click(within(section).getByRole("switch", { name: "Prazos" }));
    expect(saveAction).toHaveBeenCalledWith({ showDeadlines: false });
    await user.click(within(section).getByRole("switch", { name: "Newsletters e promoções" }));
    expect(saveAction).toHaveBeenLastCalledWith({ showNewsletters: true });
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
  });

  it("puts a switch back when the save fails", async () => {
    const { section, user } = setup({ ok: false });
    const reply = within(section).getByRole("switch", { name: "Precisa responder" });
    await user.click(reply);
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(reply).toHaveAttribute("aria-checked", "true");
  });
});
