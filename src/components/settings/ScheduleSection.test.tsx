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
      <ScheduleSection syncFrequency="HOURLY" dailySummaryTime="08:00" saveAction={saveAction} />
    </ToastProvider>,
  );
  const section = screen.getByRole("region", { name: "Atualização e resumo" });
  return {
    saveAction,
    view,
    frequency: within(section).getByRole("combobox", { name: "Atualizar o quadro" }),
    time: within(section).getByRole("combobox", { name: "Resumo do dia pronto às" }),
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
});
