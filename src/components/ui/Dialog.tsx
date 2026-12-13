"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { CloseIcon } from "../icons";
import { IconButton } from "./IconButton";

export type DialogProps = {
  open: boolean;
  /** Called on Esc, the close button, a backdrop click, or dialog.close(). */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons, right-aligned at the bottom. */
  footer?: ReactNode;
  /** Close when the dark area around the dialog is clicked. Default true. */
  dismissOnBackdrop?: boolean;
  className?: string;
  /** "alertdialog" for a confirmation that can't be undone. Default: the dialog role. */
  role?: "alertdialog";
};

/**
 * Modal dialog on the native <dialog> element with showModal(): the browser traps focus,
 * makes the page behind inert, closes on Esc and returns focus to the opener.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  dismissOnBackdrop = true,
  className,
  role,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Next.js keeps a page mounted but hidden after navigating away (Cache Components).
  // A modal left open would still block the page, so close it when hidden or unmounted.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      role={role}
      aria-modal={role ? true : undefined}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // React passes a nested dialog's close up the tree: only this one's own counts.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onClick={(event) => {
        // The click lands on <dialog> itself only outside the inner panel.
        if (dismissOnBackdrop && event.target === ref.current) onClose();
      }}
      className={cx(
        "m-auto w-[calc(100%-32px)] max-w-lg rounded-m bg-white p-0 text-black shadow-dialog",
        "backdrop:bg-overlay",
        className,
      )}
    >
      <div className="flex flex-col gap-6 p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h2 id={titleId} className="text-content-l">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="text-body-m">
                {description}
              </p>
            )}
          </div>
          <IconButton
            label="Fechar"
            icon={<CloseIcon />}
            variant="ghost"
            onClick={onClose}
            className="-mt-2 -mr-2"
          />
        </div>
        {children}
        {footer && <div className="flex flex-wrap justify-end gap-4">{footer}</div>}
      </div>
    </dialog>
  );
}
