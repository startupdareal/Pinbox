"use client";

import { HourglassIcon } from "../icons";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ToastOptions = {
  /** The first line; bold when there is a second. */
  message: string;
  /**
   * A second line, in gray (the resolve snackbar, PRD 0002 req. 14). May hold a link,
   * e.g. "suporte" in a locked feature's snackbar (PRD 0010 req. 11).
   */
  detail?: ReactNode;
  /** The lime hourglass square on the left: only the resolve snackbar has it (D45). */
  icon?: "hourglass";
  /** e.g. { label: "Desfazer", onClick } after "Concluído" (6.6). */
  action?: { label: string; onClick: () => void };
  /** Milliseconds before it hides. Default 3 s (D45). */
  duration?: number;
};

/** How long a toast stays, paused while hovered or focused (PRD 0002 req. 14, D45). */
export const TOAST_DURATION_MS = 3000;

type ToastItem = ToastOptions & { id: number };

type ToastApi = {
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/**
 * Shows short confirmations, e.g. "Salvo" (PRD req. 55), at the top center of the screen
 * for every page (D45). Wrap the signed-in layout.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { ...options, id }]);
    return id;
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext value={api}>
      {children}
      {/* Always in the page, so screen readers announce toasts added to it. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-6 z-50 flex flex-col items-center gap-2"
      >
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
        ))}
      </div>
    </ToastContext>
  );
}

function Toast({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const duration = toast.duration ?? TOAST_DURATION_MS;

  // Hover or keyboard focus pauses the timer, so there's time to reach the action.
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [paused, duration, onDismiss]);

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="surface-dark pointer-events-auto flex max-w-full items-center gap-4 rounded-m px-4 py-3 text-body-m shadow-card"
    >
      {toast.icon === "hourglass" && (
        <span className="flex size-10 flex-none items-center justify-center rounded-s bg-primary text-black">
          <HourglassIcon />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5 px-2">
        <span className={toast.detail ? "font-bold" : undefined}>{toast.message}</span>
        {toast.detail && <span className="text-body-s text-gray-700">{toast.detail}</span>}
      </span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            onDismiss();
          }}
          className="min-h-11 flex-none px-2 font-bold text-primary uppercase"
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>.");
  return api;
}
