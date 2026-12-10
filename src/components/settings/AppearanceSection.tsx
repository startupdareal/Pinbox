"use client";

// "Aparência" (D14): the note tilt switch, the last group in Settings.

import { useState } from "react";
import { SettingsSection, SwitchList } from "./SettingsSection";
import { SwitchRow } from "./SwitchRow";
import { useAutosave, type SaveSettingsAction } from "./useAutosave";

export function AppearanceSection({
  tiltNotes,
  saveAction,
}: {
  tiltNotes: boolean;
  saveAction: SaveSettingsAction;
}) {
  const { save } = useAutosave(saveAction);
  const [tilt, setTilt] = useState(tiltNotes);

  return (
    <SettingsSection title="Aparência">
      <SwitchList>
        <SwitchRow
          label="Inclinar post-its"
          description="Os post-its ficam levemente tortos, como num quadro de verdade. Nunca inclinam se o seu sistema pede menos movimento."
          checked={tilt}
          onCheckedChange={(next) => {
            setTilt(next);
            save({ tiltNotes: next }, () => setTilt(!next));
          }}
        />
      </SwitchList>
    </SettingsSection>
  );
}
