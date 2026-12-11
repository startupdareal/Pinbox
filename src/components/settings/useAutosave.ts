"use client";

// Autosave for Settings (req. 55): every change is sent as soon as it's made, and a
// toast says "Salvo" (or that it failed). Only the latest toast stays on screen.

import { useCallback, useRef, useTransition } from "react";
import { settingsErrorMessage, settingsSavedMessage, type SettingsPatch } from "@/lib/settings";
import { useToast } from "../ui/Toast";

export type SaveSettingsAction = (patch: SettingsPatch) => Promise<{ ok: boolean }>;

export function useAutosave(action: SaveSettingsAction) {
  const toast = useToast();
  const lastToast = useRef<number | null>(null);
  const [pending, startTransition] = useTransition();

  const save = useCallback(
    (patch: SettingsPatch, onFail?: () => void) => {
      startTransition(async () => {
        let ok = false;
        try {
          ok = (await action(patch)).ok;
        } catch {
          ok = false;
        }
        if (lastToast.current !== null) toast.dismiss(lastToast.current);
        lastToast.current = toast.show({
          message: ok ? settingsSavedMessage : settingsErrorMessage,
        });
        if (!ok) onFail?.();
      });
    },
    [action, toast],
  );

  return { save, pending };
}
