import { adminUsersCopy as copy } from "@/lib/admin-copy";
import { llmProviderLabel } from "@/lib/copy";
import { cx } from "@/lib/cx";
import type { AiState, GmailState, UserRow } from "@/server/admin/users";

const chipColors: Record<GmailState, string> = {
  CONNECTED: "bg-primary",
  NEEDS_RECONNECT: "bg-error",
  SYNCING: "bg-gray-400",
  DISCONNECTED: "bg-gray-400",
  NONE: "bg-gray-400",
};

/** The Gmail chip (req. 27, D154): black text on every color. */
export function GmailChip({ state }: { state: GmailState }) {
  return (
    <span
      className={cx(
        "inline-block rounded-m px-3 py-1 text-body-xss font-bold whitespace-nowrap text-black",
        chipColors[state],
      )}
    >
      {copy.gmail[state]}
    </span>
  );
}

export function aiName(ai: UserRow["ai"]): string {
  return ai.provider ? llmProviderLabel[ai.provider] : copy.aiNone;
}

/** "Funcionando", or "Com erro" / "Não conectada" underlined in red (req. 27). */
export function AiStateText({ state }: { state: AiState }) {
  return (
    <span
      className={cx(
        "text-body-xss font-bold",
        state !== "WORKING" && "underline decoration-error decoration-2 underline-offset-[3px]",
      )}
    >
      {copy.aiState[state]}
    </span>
  );
}

/** The name to show for an account: its name, or its email without one. */
export const displayName = (user: { name: string | null; email: string }) =>
  user.name?.trim() || user.email;
