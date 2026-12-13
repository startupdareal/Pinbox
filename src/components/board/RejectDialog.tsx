"use client";

import { useEffect, useRef, useState } from "react";
import type { RejectReason } from "@/generated/prisma/enums";
import { actions } from "@/lib/copy";
import { REJECT_REASONS, rejectReasonLabel } from "@/lib/reject";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

export const rejectCopy = {
  title: "Onde erramos?",
  intro: "Sobre o post-it",
  instructions:
    "Marque tudo o que se aplica. Ele sai do quadro e a gente usa sua resposta para melhorar.",
  reasons: "Motivos",
  send: "Enviar",
} as const;

export type RejectDialogProps = {
  /** The note being rejected, or null when closed. */
  note: { id: string; title: string } | null;
  /** Other words for some reasons on this note (PRD 0005 req. 4: Aguardando post-its). */
  labels?: Partial<Record<RejectReason, string>>;
  onClose: () => void;
  onSend: (noteId: string, reasons: RejectReason[]) => void;
};

/**
 * "Onde erramos?" (PRD 0002 req. 15): three reasons, "Enviar" once one is checked. Focus
 * starts on the first checkbox; the native dialog handles Esc and returns focus to the
 * thumbs-down button that opened it.
 */
export function RejectDialog({ note, labels, onClose, onSend }: RejectDialogProps) {
  const [picked, setPicked] = useState<ReadonlySet<RejectReason>>(() => new Set());
  const first = useRef<HTMLInputElement>(null);
  const open = note !== null;

  // The Dialog's own effect (a child, so it runs first) has already called showModal,
  // which focuses the close button: move focus to the first reason.
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open, note?.id]);

  // Each opening starts with nothing checked: clear them on the way out.
  const close = () => {
    setPicked(new Set());
    onClose();
  };

  const toggle = (reason: RejectReason, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(reason);
      else next.delete(reason);
      return next;
    });

  return (
    <Dialog
      open={open}
      onClose={close}
      className="max-w-[520px]"
      title={<span className="text-[34px] leading-tight font-bold">{rejectCopy.title}</span>}
      description={
        note && (
          <>
            {rejectCopy.intro} <strong>{note.title}</strong>. {rejectCopy.instructions}
          </>
        )
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {actions.cancel}
          </Button>
          <Button
            disabled={picked.size === 0}
            onClick={() => {
              if (!note || picked.size === 0) return;
              // In the dialog's order, whatever order they were checked in.
              const reasons = REJECT_REASONS.filter((reason) => picked.has(reason));
              setPicked(new Set());
              onSend(note.id, reasons);
            }}
          >
            {rejectCopy.send}
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{rejectCopy.reasons}</legend>
        {REJECT_REASONS.map((reason, index) => (
          <label
            key={reason}
            className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-s bg-gray-400 px-4 text-body-m transition-colors duration-200 hover:bg-gray-500 has-checked:bg-primary has-checked:hover:bg-primary"
          >
            <input
              ref={index === 0 ? first : undefined}
              type="checkbox"
              name="reason"
              value={reason}
              checked={picked.has(reason)}
              onChange={(event) => toggle(reason, event.target.checked)}
              className="size-5 flex-none accent-black"
            />
            {labels?.[reason] ?? rejectReasonLabel[reason]}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
