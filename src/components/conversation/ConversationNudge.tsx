"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { awaitingCopy, nudgeDialogCopy, nudgedOffChannel } from "@/lib/awaiting-copy";
import { actions as actionCopy } from "@/lib/copy";
import { cx } from "@/lib/cx";
import type { NudgeActions } from "../board/BoardScreen";
import { NudgeDialog, type NudgeTarget } from "../board/NudgeDialog";
import { useToast } from "../ui/Toast";

const copy = {
  saveFailed: "Não foi possível salvar. Tente de novo.",
  undoFailed: "Não foi possível desfazer.",
} as const;

/**
 * "Cobrar" on the conversation page (PRD 0005 req. 31): the same dialog as the board's.
 * Black once it's Hora de cobrar, gray while still waiting.
 */
export function ConversationNudge({
  target,
  due,
  actions,
}: {
  target: NudgeTarget;
  due: boolean;
  actions: NudgeActions;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function offChannel(noteId: string) {
    let result: Awaited<ReturnType<NudgeActions["offChannel"]>>;
    try {
      result = await actions.offChannel(noteId);
    } catch {
      result = { ok: false };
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
        write={actions.write}
        openTab={actions.openTab}
        onCopied={() => toast.show({ message: nudgeDialogCopy.copied })}
        onOffChannel={(noteId) => void offChannel(noteId)}
      />
    </>
  );
}
