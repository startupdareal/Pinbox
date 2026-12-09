"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cx } from "@/lib/cx";
import { MoreIcon } from "../icons";
import { IconButton, type IconButtonVariant } from "./IconButton";

export type MenuItem = {
  label: string;
  onSelect: () => void;
};

export type MenuProps = {
  /** Accessible name of the trigger, e.g. "Mais ações". */
  label: string;
  items: MenuItem[];
  icon?: ReactNode;
  triggerVariant?: IconButtonVariant;
  /** Which edge of the trigger the menu lines up with. */
  align?: "start" | "end";
  className?: string;
};

/**
 * Menu button (WAI-ARIA pattern): an icon button that opens a list of actions.
 * Keyboard: Enter/Space/↓ open on the first item, ↑ on the last; ↑/↓/Home/End move;
 * Esc closes and returns focus to the button; Tab closes and moves on.
 */
export function Menu({
  label,
  items,
  icon = <MoreIcon />,
  triggerVariant = "ghost",
  align = "end",
  className,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const triggerId = useId();
  const menuId = useId();

  // Next.js keeps a page mounted but hidden after navigating away (Cache Components).
  // Close the menu when hidden, so it isn't still open when the user comes back.
  useLayoutEffect(() => () => setOpen(false), []);

  // Move focus to the active item whenever the menu is open.
  useEffect(() => {
    if (open) itemRefs.current[active]?.focus();
  }, [open, active]);

  // Close on a click or tap outside. Focus stays where the user put it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function openAt(index: number) {
    setActive(index);
    setOpen(true);
  }

  function close({ focusTrigger }: { focusTrigger: boolean }) {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  }

  function onTriggerKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openAt(0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openAt(items.length - 1);
    }
  }

  function onMenuKeyDown(event: KeyboardEvent) {
    const last = items.length - 1;
    const moves: Record<string, () => number> = {
      ArrowDown: () => (active === last ? 0 : active + 1),
      ArrowUp: () => (active === 0 ? last : active - 1),
      Home: () => 0,
      End: () => last,
    };
    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key]());
    } else if (event.key === "Escape") {
      event.preventDefault();
      close({ focusTrigger: true });
    } else if (event.key === "Tab") {
      close({ focusTrigger: false });
    }
  }

  return (
    <div ref={wrapperRef} className={cx("relative inline-block", className)}>
      <IconButton
        ref={triggerRef}
        id={triggerId}
        label={label}
        icon={icon}
        variant={triggerVariant}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close({ focusTrigger: false }) : openAt(0))}
        onKeyDown={onTriggerKeyDown}
      />
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={onMenuKeyDown}
          className={cx(
            "absolute top-full z-20 mt-2 flex min-w-56 flex-col rounded-m bg-white py-2 shadow-menu",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close({ focusTrigger: true });
                item.onSelect();
              }}
              className="min-h-11 px-4 text-left text-body-s hover:bg-gray-400 focus-visible:bg-gray-400"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
