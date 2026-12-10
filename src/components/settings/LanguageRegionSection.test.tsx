import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { timeZoneOptions } from "@/lib/time-zones";
import { ToastProvider } from "../ui/Toast";
import { LanguageRegionSection } from "./LanguageRegionSection";
import type { SaveSettingsAction } from "./useAutosave";

function setup(result = { ok: true }) {
  const saveAction = vi.fn<SaveSettingsAction>(async () => result);
  const view = render(
    <ToastProvider>
      <LanguageRegionSection
        aiLanguage="PT_BR"
        timeZone="America/Sao_Paulo"
        timeZoneOptions={timeZoneOptions(["Europe/Lisbon"], "America/Sao_Paulo")}
        saveAction={saveAction}
      />
    </ToastProvider>,
  );
  const section = screen.getByRole("region", { name: "Idioma e região" });
  return {
    saveAction,
    view,
    language: within(section).getByRole("combobox", { name: "Idioma dos resumos" }),
    zone: within(section).getByRole("combobox", { name: "Fuso horário" }),
    user: userEvent.setup(),
  };
}

describe("LanguageRegionSection (task 10.5)", () => {
  it("shows the three languages and the zones, with the saved ones selected", async () => {
    const { language, zone, view } = setup();
    expect(language).toHaveValue("PT_BR");
    expect([...(language as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      "Português (Brasil)",
      "English",
      "Español",
    ]);
    expect(language).toHaveAccessibleDescription("Vale para os próximos post-its e resumos.");
    expect(zone).toHaveValue("America/Sao_Paulo");
    expect((zone as HTMLSelectElement).options[0].text).toBe("Brasília (GMT-3)");
    await expectNoAxeViolations(view.container);
  });

  it("saves each change at once", async () => {
    const { language, zone, saveAction, user } = setup();
    await user.selectOptions(language, "ES");
    expect(saveAction).toHaveBeenCalledWith({ aiLanguage: "ES" });
    await user.selectOptions(zone, "Europe/Lisbon");
    expect(saveAction).toHaveBeenLastCalledWith({ timeZone: "Europe/Lisbon" });
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
  });

  it("goes back when the save fails", async () => {
    const { zone, user } = setup({ ok: false });
    await user.selectOptions(zone, "America/Manaus");
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(zone).toHaveValue("America/Sao_Paulo");
  });
});
