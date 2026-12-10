"use client";

// "Atualização e resumo" (PRD req. 53; task 10.4): how often the board syncs and when the
// daily summary is ready. Each change saves at once and reschedules the user's jobs.

import { useState } from "react";
import type { SyncFrequency } from "@/generated/prisma/enums";
import { syncFrequencyLabel } from "@/lib/copy";
import { SUMMARY_TIMES } from "@/lib/settings";
import { Select } from "../ui/Select";
import { SettingsSection } from "./SettingsSection";
import { useAutosave, type SaveSettingsAction } from "./useAutosave";

const frequencies: SyncFrequency[] = ["EVERY_15_MIN", "HOURLY", "TWICE_DAILY"];
type SummaryTime = (typeof SUMMARY_TIMES)[number];

export function ScheduleSection({
  syncFrequency,
  dailySummaryTime,
  saveAction,
}: {
  syncFrequency: SyncFrequency;
  dailySummaryTime: string;
  saveAction: SaveSettingsAction;
}) {
  const { save } = useAutosave(saveAction);
  const [frequency, setFrequency] = useState(syncFrequency);
  const [time, setTime] = useState(dailySummaryTime);

  return (
    <SettingsSection title="Atualização e resumo">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
        <Select
          label="Atualizar o quadro"
          value={frequency}
          options={frequencies.map((value) => ({ value, label: syncFrequencyLabel[value] }))}
          onChange={(event) => {
            const before = frequency;
            const next = event.target.value as SyncFrequency;
            setFrequency(next);
            save({ syncFrequency: next }, () => setFrequency(before));
          }}
        />
        <Select
          label="Resumo do dia pronto às"
          value={time}
          options={SUMMARY_TIMES.map((value) => ({ value, label: value }))}
          onChange={(event) => {
            const before = time;
            const next = event.target.value as SummaryTime;
            setTime(next);
            save({ dailySummaryTime: next }, () => setTime(before));
          }}
        />
      </div>
    </SettingsSection>
  );
}
