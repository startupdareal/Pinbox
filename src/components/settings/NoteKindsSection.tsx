"use client";

// "O que vira post-it" (PRD req. 52, D13; task 10.3): one switch per category plus
// "Newsletters e promoções". Each change saves at once and moves existing notes too.

import { useState } from "react";
import { cx } from "@/lib/cx";
import type { SettingsPatch } from "@/lib/settings";
import { SettingsSection, SwitchList } from "./SettingsSection";
import { SwitchRow } from "./SwitchRow";
import { useAutosave, type SaveSettingsAction } from "./useAutosave";

export type NoteKindKey =
  "showNeedsReply" | "showNeedsAction" | "showDeadlines" | "showGoodToKnow" | "showNewsletters";

export type NoteKindValues = Record<NoteKindKey, boolean>;

/** Rows in the design's order, with its copy and each note's colour. */
export const noteKinds: { key: NoteKindKey; label: string; description: string; swatch: string }[] =
  [
    {
      key: "showNeedsReply",
      label: "Precisa responder",
      description: "Alguém fez uma pergunta ou pediu algo a você.",
      swatch: "bg-note-reply",
    },
    {
      key: "showNeedsAction",
      label: "Precisa de ação",
      description: "Formulários, downloads e assinaturas que não são uma resposta.",
      swatch: "bg-note-action border border-gray-700",
    },
    {
      key: "showDeadlines",
      label: "Prazos",
      description: "E-mails com data limite, vencimento ou mudança de preço.",
      swatch: "bg-note-deadline border border-gray-700",
    },
    {
      key: "showGoodToKnow",
      label: "Para saber",
      description: "Novidades relevantes que não pedem nada de você.",
      swatch: "bg-note-fyi border border-gray-700",
    },
    {
      key: "showNewsletters",
      label: "Newsletters e promoções",
      description: "Normalmente ficam em Ignorados. Ligue para vê-las no quadro.",
      swatch: "bg-gray-500",
    },
  ];

export function NoteKindsSection({
  values,
  saveAction,
}: {
  values: NoteKindValues;
  saveAction: SaveSettingsAction;
}) {
  const { save } = useAutosave(saveAction);
  const [current, setCurrent] = useState(values);

  function change(key: NoteKindKey, next: boolean) {
    setCurrent((before) => ({ ...before, [key]: next }));
    save({ [key]: next } as SettingsPatch, () =>
      setCurrent((before) => ({ ...before, [key]: !next })),
    );
  }

  return (
    <SettingsSection
      title="O que vira post-it"
      description="Desligue um tipo e esses e-mails vão para Ignorados em vez do quadro."
    >
      <SwitchList>
        {noteKinds.map((kind) => (
          <SwitchRow
            key={kind.key}
            label={kind.label}
            description={kind.description}
            checked={current[kind.key]}
            onCheckedChange={(next) => change(kind.key, next)}
            swatch={
              <span
                aria-hidden="true"
                className={cx("size-6 flex-none rounded-[6px] box-border", kind.swatch)}
              />
            }
          />
        ))}
      </SwitchList>
    </SettingsSection>
  );
}
