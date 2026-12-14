import { FEATURE_LOCKED, lockedCopy } from "@/lib/features";
import type { useToast } from "../ui/Toast";
import { SupportLine } from "./SupportLine";

/** An action's answer when its feature is off (PRD 0010 req. 12, 16). */
export function isFeatureLocked(result: { ok: boolean; error?: string }): boolean {
  return !result.ok && result.error === FEATURE_LOCKED;
}

/** Long enough to reach the "suporte" link; hover and focus pause it too. */
const LOCKED_TOAST_MS = 6000;

/**
 * "A cobrança de resposta está desativada na sua conta." with the support line (req. 11):
 * a click on the locked "Cobrar", or the server's answer from a dialog opened before.
 */
export function showNudgeLocked(
  toast: ReturnType<typeof useToast>,
  supportEmail: string | null,
): void {
  toast.show({
    message: lockedCopy.nudgeSnackbar,
    detail: <SupportLine supportEmail={supportEmail} />,
    duration: LOCKED_TOAST_MS,
  });
}
