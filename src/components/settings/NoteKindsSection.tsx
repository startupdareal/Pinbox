"use client";

// "O que vira post-it" (PRD req. 52, D13; task 10.3): one switch per category plus
// "Newsletters e promoções". Each change saves at once and moves existing notes too.
//
// v5 (PRD 0005 req. 33, D117, D120): "Aguardando resposta" is the last row, with a dashed
// swatch; while it's on, "Avisar para cobrar depois de" picks 2, 3, 5 or 7 business days.
// Switched off, those post-its only leave the board (they don't go to Ignorados).

import { useState } from "react";
import { FOLLOW_UP_DAYS, type FollowUpDays } from "@/lib/awaiting";
import { cx } from "@/lib/cx";
import type { SettingsPatch } from "@/lib/settings";
import { SegmentedControl } from "../ui/SegmentedControl";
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

export const awaitingSettingsCopy = {
  label: "Aguardando resposta",
  description: "E-mails que você enviou e que ainda não tiveram retorno.",
  wait: "Avisar para cobrar depois de",
  days: (n: number) => `${n} dias úteis`,
  subtitle:
    "Desligue um tipo e esses e-mails vão para Ignorados em vez do quadro. Aguardando resposta é a exceção: desligado, só sai do quadro.",
} as const;

export type AwaitingSettingsValues = {
  showAwaitingReply: boolean;
  followUpAfterBusinessDays: FollowUpDays;
};

export function NoteKindsSection({
  values,
  awaiting,
  saveAction,
}: {
  values: NoteKindValues;
  awaiting: AwaitingSettingsValues;
  saveAction: SaveSettingsAction;
}) {
  const { save } = useAutosave(saveAction);
  const [current, setCurrent] = useState(values);
  const [waiting, setWaiting] = useState(awaiting);

  function changeAwaiting(patch: Partial<AwaitingSettingsValues>) {
    const before = waiting;
    setWaiting({ ...before, ...patch });
    save(patch as SettingsPatch, () => setWaiting(before));
  }

  function change(key: NoteKindKey, next: boolean) {
    setCurrent((before) => ({ ...before, [key]: next }));
    save({ [key]: next } as SettingsPatch, () =>
      setCurrent((before) => ({ ...before, [key]: !next })),
    );
  }

  return (
    <SettingsSection title="O que vira post-it" description={awaitingSettingsCopy.subtitle}>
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
        <SwitchRow
          label={awaitingSettingsCopy.label}
          description={awaitingSettingsCopy.description}
          checked={waiting.showAwaitingReply}
          onCheckedChange={(next) => changeAwaiting({ showAwaitingReply: next })}
          swatch={
            <span
              aria-hidden="true"
              className="box-border size-6 flex-none rounded-[6px] border-2 border-dashed border-black bg-white"
            />
          }
        />
        {waiting.showAwaitingReply && (
          <li className="py-4 pl-10">
            <SegmentedControl
              label={awaitingSettingsCopy.wait}
              options={FOLLOW_UP_DAYS.map((value) => ({
                value,
                label: awaitingSettingsCopy.days(value),
              }))}
              value={waiting.followUpAfterBusinessDays}
              onChange={(next) => changeAwaiting({ followUpAfterBusinessDays: next })}
            />
          </li>
        )}
      </SwitchList>
    </SettingsSection>
  );
}
