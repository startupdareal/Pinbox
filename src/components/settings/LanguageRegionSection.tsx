"use client";

// "Idioma e região" (PRD req. 54; task 10.5): the language AI summaries are written in,
// and the time zone (from the browser until the user picks one here).

import { useState } from "react";
import type { AiLanguage } from "@/generated/prisma/enums";
import { aiLanguageLabel } from "@/lib/copy";
import { Select, type SelectOption } from "../ui/Select";
import { SettingsSection } from "./SettingsSection";
import { useAutosave, type SaveSettingsAction } from "./useAutosave";

const languages: AiLanguage[] = ["PT_BR", "EN", "ES"];

export function LanguageRegionSection({
  aiLanguage,
  timeZone,
  timeZoneOptions,
  saveAction,
}: {
  aiLanguage: AiLanguage;
  timeZone: string;
  /** From timeZoneOptions() on the server, so both sides render the same list. */
  timeZoneOptions: SelectOption[];
  saveAction: SaveSettingsAction;
}) {
  const { save } = useAutosave(saveAction);
  const [language, setLanguage] = useState(aiLanguage);
  const [zone, setZone] = useState(timeZone);

  return (
    <SettingsSection title="Idioma e região">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
        <Select
          label="Idioma dos resumos"
          hint="Vale para os próximos post-its e resumos."
          value={language}
          options={languages.map((value) => ({ value, label: aiLanguageLabel[value] }))}
          onChange={(event) => {
            const before = language;
            const next = event.target.value as AiLanguage;
            setLanguage(next);
            save({ aiLanguage: next }, () => setLanguage(before));
          }}
        />
        <Select
          label="Fuso horário"
          hint="Usado nos horários, nos prazos e na hora do resumo do dia."
          value={zone}
          options={timeZoneOptions}
          onChange={(event) => {
            const before = zone;
            const next = event.target.value;
            setZone(next);
            save({ timeZone: next }, () => setZone(before));
          }}
        />
      </div>
    </SettingsSection>
  );
}
