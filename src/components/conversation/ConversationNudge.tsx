"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { awaitingCopy, nudgeDialogCopy, nudgedOffChannel } from "@/lib/awaiting-copy";
import { actions as actionCopy } from "@/lib/copy";
import { cx } from "@/lib/cx";
import { lockedCopy } from "@/lib/features";
import { isFeatureLocked, showNudgeLocked } from "../features/locked-toast";
import { LockIcon } from "../icons";
import type { NudgeActions } from "../board/BoardScreen";
import { NudgeDialog, type NudgeTarget } from "../board/NudgeDialog";
import { useToast } from "../ui/Toast";

const copy = {
  saveFailed: "Não foi possível salvar. Tente de novo.",
  undoFailed: "Não foi possível desfazer.",
} as const;

/**
 * "Cobrar" on the conversation page (PRD 0005 req. 31): the same dialog as the board's.
 * Black once it's Hora de cobrar, gray while still waiting. Locked when "Cobrança de
 * resposta" is off (PRD 0010 req. 11): no dialog, the snackbar says why.
 */
export function ConversationNudge({
  target,
  due,
  actions,
  locked = false,
  supportEmail = null,
}: {
  target: NudgeTarget;
  due: boolean;
  actions: NudgeActions;
  locked?: boolean;
  supportEmail?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const toast = useToast();

  // A dialog opened before the feature went off: the server says no (req. 22).
  const actionsWrite = actions.write;
  const write = useCallback(
    async (noteId: string) => {
      const result = await actionsWrite(noteId);
      if (isFeatureLocked(result)) {
        setOpen(false);
        showNudgeLocked(toast, supportEmail);
        router.refresh();
      }
      return result;
    },
    [actionsWrite, toast, supportEmail, router],
  );

  if (locked) {
    return (
      <button
        type="button"
        aria-disabled="true"
        aria-label={lockedCopy.nudgeLabel}
        onClick={() => showNudgeLocked(toast, supportEmail)}
        className="inline-flex h-11 flex-none cursor-not-allowed items-center gap-2 rounded-m bg-gray-400 px-5 text-body-s font-bold text-[#595959]"
      >
        <LockIcon size={16} />
        {lockedCopy.nudge}
      </button>
    );
  }

  async function offChannel(noteId: string) {
    let result: Awaited<ReturnType<NudgeActions["offChannel"]>>;
    try {
      result = await actions.offChannel(noteId);
    } catch {
      result = { ok: false };
    }
    if (isFeatureLocked(result)) {
      showNudgeLocked(toast, supportEmail);
      router.refresh();
      return;
    }
    if (!result.ok) {
      toast.show({ message: copy.saveFailed });
      return;
    }
    const { nudgeId } = result;
    router.refresh();
    toast.show({
      message: nudgedOffChannel(result.businessDays),
      action: {
        label: actionCopy.undo,
        onClick: () => {
          actions.undoOffChannel(nudgeId).then(
            ({ ok }) => (ok ? router.refresh() : toast.show({ message: copy.undoFailed })),
            () => toast.show({ message: copy.undoFailed }),
          );
        },
      },
    });
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={awaitingCopy.nudgeLabel(target.title)}
        onClick={() => setOpen(true)}
        className={cx(
          "h-11 flex-none rounded-m px-5 text-body-s font-bold transition-colors duration-200",
          due
            ? "bg-black text-white hover:bg-black/85"
            : "bg-gray-400 text-black hover:bg-gray-500",
        )}
      >
        {awaitingCopy.nudge}
      </button>
      <NudgeDialog
        note={open ? target : null}
        onClose={() => setOpen(false)}
        write={write}
        openTab={actions.openTab}
        onCopied={() => toast.show({ message: nudgeDialogCopy.copied })}
        onOffChannel={(noteId) => void offChannel(noteId)}
      />
    </>
  );
}
