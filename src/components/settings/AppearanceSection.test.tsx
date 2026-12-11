import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ToastProvider } from "../ui/Toast";
import { AppearanceSection } from "./AppearanceSection";
import type { SaveSettingsAction } from "./useAutosave";

function setup(result: { ok: boolean } | Error = { ok: true }, tiltNotes = true) {
  const saveAction = vi.fn<SaveSettingsAction>(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  const view = render(
    <ToastProvider>
      <AppearanceSection tiltNotes={tiltNotes} saveAction={saveAction} />
    </ToastProvider>,
  );
  const toggle = screen.getByRole("switch", { name: "Inclinar post-its" });
  return { saveAction, toggle, view, user: userEvent.setup() };
}

describe("AppearanceSection and autosave (task 10.1)", () => {
  it("saves the switch at once and says Salvo", async () => {
    const { saveAction, toggle, view, user } = setup();
    expect(screen.getByRole("region", { name: "Aparência" })).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(toggle).toHaveAccessibleDescription(/levemente tortos/);
    await expectNoAxeViolations(view.container);

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(saveAction).toHaveBeenCalledWith({ tiltNotes: false });
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Salvo");
  });

  it("keeps a single Salvo toast after several quick changes", async () => {
    const { saveAction, toggle, user } = setup();
    await user.click(toggle);
    await user.click(toggle);
    await user.click(toggle);
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getAllByText("Salvo")).toHaveLength(1));
    expect(saveAction).toHaveBeenLastCalledWith({ tiltNotes: false });
  });

  it("puts the switch back and says so when the save is refused", async () => {
    const { toggle, user } = setup({ ok: false });
    await user.click(toggle);
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText("Salvo")).not.toBeInTheDocument();
  });

  it("treats a network failure like a refused save", async () => {
    const { toggle, user } = setup(new Error("offline"), false);
    await user.click(toggle);
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});
