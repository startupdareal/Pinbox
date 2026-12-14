"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  SUGGESTION_POLL_MS,
  SUGGESTION_POLL_TIMEOUT_MS,
  suggestionsCopy as copy,
  type SuggestionActions,
  type SuggestionCard,
} from "@/lib/board-suggestions";
import { lockedCopy } from "@/lib/features";
import { routes } from "@/lib/routes";
import { SupportLine } from "../features/SupportLine";
import { LockIcon, MagicWand } from "../icons";
import { useToast } from "../ui/Toast";

// "Sugerir quadros" under "Meus quadros" (PRD 0008 §4.1–4.2): the button, and on the board
// the panel with the AI's suggestions. Everything it does goes through `actions`, so the
// demo can run the same panel on made-up post-its (D211).

type View =
  | { kind: "loading" }
  | { kind: "cards"; cards: SuggestionCard[] }
  | { kind: "empty" }
  | { kind: "too_few" }
  | { kind: "error" }
  | { kind: "limit" };

const cardsView = (cards: SuggestionCard[]): View =>
  cards.length ? { kind: "cards", cards } : { kind: "empty" };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const triggerClasses =
  "flex min-h-12 w-full items-center gap-3 rounded-m bg-white px-4 text-left text-button-m leading-[1.3] text-black no-underline shadow-[0_4px_16px_rgba(0,0,0,0.06)] hover:bg-white/80";

function TriggerContent() {
  return (
    <>
      <MagicWand className="flex-none" />
      <span className="flex-auto">{copy.button}</span>
      {/* A space, so screen readers say "Sugerir quadros IA", not one word. */}{" "}
      <span className="flex-none rounded-s bg-cta px-2 py-0.5 text-[11px] leading-normal font-bold text-white">
        {copy.aiTag}
      </span>
    </>
  );
}

/**
 * The button when the feature is off (PRD 0010 req. 14–15): gray, the wand faded, a
 * padlock tile instead of "IA". It never opens the panel or asks the server; a click
 * shows or hides why. `?sugerir=1` is dropped without asking.
 */
export function LockedSuggestBoards({ supportEmail }: { supportEmail: string | null }) {
  const [showNote, setShowNote] = useState(false);
  const noteId = useId();
  return (
    <>
      <Suspense fallback={null}>
        <OpenFromLink onOpen={ignore} />
      </Suspense>
      <button
        type="button"
        aria-disabled="true"
        aria-label={lockedCopy.suggestLabel}
        aria-describedby={showNote ? noteId : undefined}
        title={lockedCopy.suggestTitle}
        onClick={() => setShowNote((shown) => !shown)}
        className="flex min-h-12 w-full cursor-not-allowed items-center gap-3 rounded-m bg-gray-400 px-4 text-left text-button-m leading-[1.3] text-[#595959]"
      >
        <MagicWand className="flex-none opacity-45" />
        <span className="flex-auto">{lockedCopy.suggest}</span>
        <span
          aria-hidden="true"
          className="flex size-[26px] flex-none items-center justify-center rounded-s bg-white text-black"
        >
          <LockIcon size={14} />
        </span>
      </button>
      {/* Always in the page, so the text is announced when it appears. */}
      <p
        id={noteId}
        aria-live="polite"
        className="empty:hidden rounded-m bg-white px-3 py-2 text-body-xss"
      >
        {showNote && (
          <>
            {lockedCopy.suggestNote} <SupportLine supportEmail={supportEmail} />
          </>
        )}
      </p>
    </>
  );
}

const ignore = () => {};

export type SuggestBoardsProps = {
  /** Null outside the board, or before the page knows where it is: the button is a link. */
  actions: SuggestionActions | null;
};

/**
 * On `/quadro` a `<button>` that opens and closes the panel below it (req. 2); anywhere
 * else a link to `/quadro?sugerir=1` (req. 3, D195).
 */
export function SuggestBoards({ actions }: SuggestBoardsProps) {
  if (!actions) {
    return (
      <Link href={routes.suggestBoards} className={triggerClasses}>
        <TriggerContent />
      </Link>
    );
  }
  return <SuggestPanel actions={actions} />;
}

function SuggestPanel({ actions }: { actions: SuggestionActions }) {
  const toast = useToast();
  const router = useRouter();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  /** Each request gets a number; closing the panel or a new request makes the old one stale. */
  const run = useRef(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const createRefs = useRef(new Map<string, HTMLButtonElement>());
  /** Where focus goes once the answered card is gone (req. 11). */
  const focusAfter = useRef<string | "button" | null>(null);
  const seen = useRef(new Set<string>());

  const load = useCallback(async () => {
    const id = ++run.current;
    const show = (next: View) => {
      if (run.current === id) setView(next);
    };
    setView({ kind: "loading" });
    try {
      const start = await actions.request();
      if (start.state === "ready") return show(cardsView(start.cards));
      if (start.state === "too_few") return show({ kind: "too_few" });
      if (start.state === "limit") return show({ kind: "limit" });
      if (start.state === "no_llm") return show({ kind: "error" });
      if (start.state === "locked") {
        // Turned off after this page loaded (PRD 0010 req. 22): the refresh locks the button.
        setOpen(false);
        router.refresh();
        return;
      }
      // Queued: ask every 1.5 s for at most 30 s (req. 16–17).
      const deadline = Date.now() + SUGGESTION_POLL_TIMEOUT_MS;
      while (run.current === id) {
        await wait(SUGGESTION_POLL_MS);
        if (run.current !== id) return;
        const poll = await actions.poll(start.batchId);
        if (poll.state === "ready") return show(cardsView(poll.cards));
        if (poll.state === "failed" || Date.now() >= deadline) return show({ kind: "error" });
      }
    } catch {
      show({ kind: "error" });
    }
  }, [actions, router]);

  const openPanel = useCallback(() => {
    setOpen(true);
    void load();
  }, [load]);

  function toggle() {
    if (open) {
      // Pending suggestions stay pending (req. 10); a running request is let go.
      run.current += 1;
      setOpen(false);
    } else {
      openPanel();
    }
  }

  // Stop asking when the panel goes away with the page.
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  // The cards on screen count as shown, once each (req. 23).
  useEffect(() => {
    if (view.kind !== "cards") return;
    const fresh = view.cards.map((c) => c.id).filter((id) => !seen.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) seen.current.add(id);
    void actions.seen(fresh);
  }, [view, actions]);

  // After an answer: the next card's "Criar", or the button when none is left (req. 11).
  // A layout effect, so focus never rests on the page while the card goes.
  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target === "button") buttonRef.current?.focus();
    else createRefs.current.get(target)?.focus();
  }, [view]);

  function removeCard(id: string) {
    setView((current) => {
      if (current.kind !== "cards") return current;
      const index = current.cards.findIndex((c) => c.id === id);
      if (index === -1) return current;
      const rest = current.cards.filter((c) => c.id !== id);
      focusAfter.current = rest.length ? rest[Math.min(index, rest.length - 1)].id : "button";
      return cardsView(rest);
    });
  }

  async function undo(id: string) {
    try {
      const result = await actions.undo(id);
      if (!result.ok) toast.show({ message: copy.undoFailed });
    } catch {
      toast.show({ message: copy.undoFailed });
    }
  }

  async function answer(card: SuggestionCard, kind: "accept" | "dismiss") {
    // One answer per card; the buttons stay focusable meanwhile (aria-disabled).
    if (busy.has(card.id)) return;
    setBusy((current) => new Set(current).add(card.id));
    try {
      if (kind === "dismiss") {
        await actions.dismiss(card.id);
        // Answered here or elsewhere: either way the card goes.
        removeCard(card.id);
        return;
      }
      const result = await actions.accept(card.id);
      removeCard(card.id);
      if (result.ok) {
        toast.show({
          message: copy.created(result.name),
          detail: copy.createdDetail,
          action: { label: copy.undo, onClick: () => void undo(card.id) },
        });
      }
    } catch {
      toast.show({ message: copy.answerFailed });
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(card.id);
        return next;
      });
    }
  }

  return (
    <>
      <Suspense fallback={null}>
        <OpenFromLink onOpen={openPanel} />
      </Suspense>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
        className={triggerClasses}
      >
        <TriggerContent />
      </button>
      <div
        id={panelId}
        hidden={!open}
        aria-live="polite"
        className="flex flex-col gap-2 rounded-m bg-white p-3"
      >
        {open && (
          <>
            {view.kind === "loading" && <PanelText>{copy.loading}</PanelText>}
            {view.kind === "cards" &&
              view.cards.map((card) => (
                <div key={card.id} className="flex flex-col gap-1 rounded-s bg-gray-300 p-2.5">
                  <span className="text-body-s leading-[1.4] font-bold">{card.name}</span>
                  <span className="text-body-xss">{card.reason}</span>
                  <div className="mt-1 flex gap-2">
                    <button
                      ref={(element) => {
                        if (element) createRefs.current.set(card.id, element);
                        else createRefs.current.delete(card.id);
                      }}
                      type="button"
                      aria-label={copy.createLabel(card.name)}
                      aria-disabled={busy.has(card.id)}
                      onClick={() => void answer(card, "accept")}
                      className="h-9 rounded-s bg-primary px-3.5 text-button-s whitespace-nowrap text-black hover:bg-primary/85 aria-disabled:opacity-60"
                    >
                      {copy.create}
                    </button>
                    <button
                      type="button"
                      aria-label={copy.dismissLabel(card.name)}
                      aria-disabled={busy.has(card.id)}
                      onClick={() => void answer(card, "dismiss")}
                      className="h-9 rounded-s px-3 text-button-s font-semibold whitespace-nowrap text-black underline underline-offset-[3px] aria-disabled:opacity-60"
                    >
                      {copy.dismiss}
                    </button>
                  </div>
                </div>
              ))}
            {view.kind === "empty" && <PanelText>{copy.empty}</PanelText>}
            {view.kind === "too_few" && <PanelText>{copy.tooFew}</PanelText>}
            {view.kind === "limit" && <PanelText>{copy.limit}</PanelText>}
            {view.kind === "error" && (
              <div className="flex flex-col items-start gap-1">
                <PanelText>{copy.error}</PanelText>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="min-h-11 px-1 text-button-s font-semibold text-black underline underline-offset-[3px]"
                >
                  {copy.retry}
                </button>
              </div>
            )}
            <p className="px-1 text-[11px] leading-normal text-[#595959]">{copy.footer}</p>
          </>
        )}
      </div>
    </>
  );
}

/** Loading and empty texts: 12 px, the nearest body size to the design's 13 px. */
function PanelText({ children }: { children: string }) {
  return <p className="px-1 py-2 text-body-xss">{children}</p>;
}

/**
 * `/quadro?sugerir=1` from another page's button opens the panel and asks at once; the
 * parameter then leaves the address, so a reload doesn't ask again (req. 3, D212).
 */
function OpenFromLink({ onOpen }: { onOpen: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const wanted = params.get("sugerir") === "1";
  const handled = useRef(false);
  useEffect(() => {
    if (!wanted || handled.current) return;
    handled.current = true;
    onOpen();
    const rest = new URLSearchParams(params.toString());
    rest.delete("sugerir");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [wanted, params, pathname, router, onOpen]);
  return null;
}
