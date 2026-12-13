"use client";

import { useEffect, useRef, useState } from "react";
import { nudgeDialogCopy } from "@/lib/awaiting-copy";
import { actions } from "@/lib/copy";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

export type NudgeTarget = { id: string; title: string; gmailUrl: string };

export type NudgeDialogProps = {
  /** The post-it being followed up, or null when closed. */
  note: NudgeTarget | null;
  onClose: () => void;
  /** Writes the text (one AI call). Never stored: it lives in this component's state only. */
  write: (noteId: string) => Promise<{ ok: true; text: string } | { ok: false }>;
  /** After "Copiar e abrir no Gmail" copied the text and opened the thread. */
  onCopied: () => void;
  /** "Já cobrei por outro canal" (req. 15). */
  onOffChannel: (noteId: string) => void;
  /** Opens the thread; a prop so tests don't open windows. */
  openTab?: (url: string) => void;
  /** The clipboard; a prop for tests. Undefined when the browser has none. */
  copyText?: ((text: string) => Promise<void>) | null;
};

type TextState = { status: "writing" } | { status: "ready"; text: string } | { status: "failed" };

const defaultOpenTab = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
const defaultCopy = () =>
  typeof navigator !== "undefined" && navigator.clipboard
    ? (text: string) => navigator.clipboard.writeText(text)
    : null;

/**
 * "Cobrar resposta" (PRD 0005 req. 27): writes a follow-up when it opens, then copies it and
 * opens the thread in Gmail for the user to paste and send. Pinbox sends nothing.
 */
export function NudgeDialog({
  note,
  onClose,
  write,
  onCopied,
  onOffChannel,
  openTab = defaultOpenTab,
  copyText,
}: NudgeDialogProps) {
  // The answer is tied to the post-it it was written for: until this opening's arrives,
  // the box says "Escrevendo a cobrança…".
  const [answer, setAnswer] = useState<{ noteId: string; state: TextState } | null>(null);
  const [copyFailedFor, setCopyFailedFor] = useState<string | null>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const noteId = note?.id ?? null;
  const state: TextState =
    answer && answer.noteId === noteId ? answer.state : { status: "writing" };
  const copyFailed = noteId !== null && copyFailedFor === noteId;

  // A fresh text each time the dialog opens; an answer for a dialog already closed or
  // reopened on another post-it is dropped.
  useEffect(() => {
    if (!noteId) return;
    let current = true;
    const settle = (next: TextState) => {
      if (current) setAnswer({ noteId, state: next });
    };
    write(noteId).then(
      (result) => settle(result.ok ? { status: "ready", text: result.text } : { status: "failed" }),
      () => settle({ status: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [noteId, write]);

  const close = () => {
    // Drop the text with the dialog: it's never kept (req. 27).
    setAnswer(null);
    setCopyFailedFor(null);
    onClose();
  };

  const selectText = () => {
    const node = textRef.current;
    const selection = typeof window !== "undefined" ? window.getSelection() : null;
    if (!node || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
    node.focus();
  };

  const copyAndOpen = () => {
    if (!note || state.status !== "ready") return;
    const copy = copyText === undefined ? defaultCopy() : copyText;
    // Both inside the click (req. 27, tech notes): the copy starts first, and the tab opens
    // in the same gesture so no popup blocker stops it. If the copy then fails, the tab is
    // already open: the dialog stays, with the text selected to copy by hand.
    const copied = copy ? copy(state.text) : Promise.reject(new Error("no clipboard"));
    openTab(note.gmailUrl);
    copied.then(
      () => {
        close();
        onCopied();
      },
      () => {
        setCopyFailedFor(note.id);
        selectText();
      },
    );
  };

  const failed = state.status === "failed";

  return (
    <Dialog
      open={note !== null}
      onClose={close}
      className="max-w-[520px]"
      title={<span className="text-[34px] leading-tight font-bold">{nudgeDialogCopy.title}</span>}
      description={
        note && (
          <>
            {nudgeDialogCopy.about} <strong>{note.title}</strong>. {nudgeDialogCopy.instructions}
          </>
        )
      }
      footer={
        <div className="flex w-full flex-col items-end gap-3">
          <div className="flex flex-wrap justify-end gap-4">
            <Button variant="secondary" onClick={close}>
              {actions.cancel}
            </Button>
            {failed ? (
              <Button
                onClick={() => {
                  if (!note) return;
                  openTab(note.gmailUrl);
                  close();
                }}
              >
                {nudgeDialogCopy.open}
              </Button>
            ) : (
              // aria-disabled, not disabled: it stays in the tab order while the text
              // is written (D116); the click does nothing until then.
              <Button
                aria-disabled={state.status !== "ready" || undefined}
                className="aria-disabled:cursor-not-allowed aria-disabled:bg-gray-500 aria-disabled:text-black"
                onClick={copyAndOpen}
              >
                {nudgeDialogCopy.copyAndOpen}
              </Button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!note) return;
              const id = note.id;
              close();
              onOffChannel(id);
            }}
            className="min-h-11 text-body-s font-semibold underline underline-offset-4 hover:no-underline"
          >
            {nudgeDialogCopy.offChannel}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <p
          ref={textRef}
          tabIndex={-1}
          aria-live="polite"
          aria-busy={state.status === "writing"}
          className="min-h-24 rounded-m bg-gray-400 p-4 text-[16px] leading-normal whitespace-pre-wrap select-text"
        >
          {state.status === "ready"
            ? state.text
            : failed
              ? nudgeDialogCopy.failed
              : nudgeDialogCopy.writing}
        </p>
        {copyFailed && (
          <p role="alert" className="text-body-s font-semibold">
            {nudgeDialogCopy.copyFailed}
          </p>
        )}
      </div>
    </Dialog>
  );
}
