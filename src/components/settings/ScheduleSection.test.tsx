import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ToastProvider } from "../ui/Toast";
import { ScheduleSection } from "./ScheduleSection";
import type { SaveSettingsAction } from "./useAutosave";

function setup(result = { ok: true }) {
  const saveAction = vi.fn<SaveSettingsAction>(async () => result);
  const view = render(
    <ToastProvider>
      <ScheduleSection
        readWindowDays={7}
        syncFrequency="HOURLY"
        dailySummaryTime="08:00"
        saveAction={saveAction}
      />
    </ToastProvider>,
  );
  const section = screen.getByRole("region", { name: "Atualização e resumo" });
  return {
    saveAction,
    view,
    frequency: within(section).getByRole("combobox", { name: "Atualizar o quadro" }),
    time: within(section).getByRole("combobox", { name: "Resumo do dia pronto às" }),
    window: within(section).getByRole("radiogroup", { name: "Ler e-mails dos últimos" }),
    user: userEvent.setup(),
  };
}

describe("ScheduleSection (task 10.4)", () => {
  it("offers the PRD's options with the saved ones selected", async () => {
    const { frequency, time, view } = setup();
    expect(frequency).toHaveValue("HOURLY");
    expect([...(frequency as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      "A cada 15 minutos",
      "A cada hora",
      "Duas vezes por dia",
    ]);
    expect(time).toHaveValue("08:00");
    expect([...(time as HTMLSelectElement).options].map((o) => o.value)).toEqual([
      "07:00",
      "08:00",
      "09:00",
      "18:00",
    ]);
    await expectNoAxeViolations(view.container);
  });

  it("saves each dropdown as soon as it changes", async () => {
    const { frequency, time, saveAction, user } = setup();
    await user.selectOptions(frequency, "EVERY_15_MIN");
    expect(saveAction).toHaveBeenCalledWith({ syncFrequency: "EVERY_15_MIN" });
    await user.selectOptions(time, "18:00");
    expect(saveAction).toHaveBeenLastCalledWith({ dailySummaryTime: "18:00" });
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
  });

  it("goes back to the saved value when the save fails", async () => {
    const { time, user } = setup({ ok: false });
    await user.selectOptions(time, "07:00");
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(time).toHaveValue("08:00");
  });

  it("offers the reading window first, with the saved one chosen (PRD 0002 req. 6)", async () => {
    const { window, view } = setup();
    expect(
      within(window)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual([
      "Últimos 30 dias",
      "Últimos 15 dias",
      "Últimos 7 dias",
      "Últimos 3 dias",
      "Último dia",
    ]);
    expect(within(window).getByRole("radio", { checked: true })).toHaveTextContent(
      "Últimos 7 dias",
    );
    expect(window).toHaveAccessibleDescription(/Hoje: últimos 7 dias\.$/);
    // It's the section's first control, and the "Mudar o padrão" link's target.
    const section = screen.getByRole("region", { name: "Atualização e resumo" });
    expect(within(section).getAllByRole("radiogroup")[0]).toBe(window);
    expect(view.container.querySelector("#periodo-de-leitura")).toContainElement(window);
    await expectNoAxeViolations(view.container);
  });

  it("saves the window as soon as it changes, and updates the help text", async () => {
    const { window, saveAction, user } = setup();
    await user.click(within(window).getByRole("radio", { name: "Últimos 30 dias" }));
    expect(saveAction).toHaveBeenCalledWith({ readWindowDays: 30 });
    expect(window).toHaveAccessibleDescription(/Hoje: últimos 30 dias\.$/);
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
  });

  it("goes back to the saved window when the save fails", async () => {
    const { window, user } = setup({ ok: false });
    await user.click(within(window).getByRole("radio", { name: "Último dia" }));
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(within(window).getByRole("radio", { checked: true })).toHaveTextContent(
      "Últimos 7 dias",
    );
  });
});
