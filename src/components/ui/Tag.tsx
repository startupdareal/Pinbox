import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type TagTone = "black" | "lime" | "orange" | "white" | "gray" | "cream" | "error";

// Every pair here passes 4.5:1 (src/lib/contrast.test.ts).
const tones: Record<TagTone, string> = {
  black: "bg-black text-white",
  lime: "bg-primary text-black",
  orange: "bg-secondary text-black",
  white: "bg-white text-black",
  gray: "bg-gray-400 text-black",
  cream: "bg-tertiary text-black",
  error: "bg-error text-black",
};

export type TagProps = HTMLAttributes<HTMLSpanElement> & { tone?: TagTone };

/** Small bold label: note categories ("Prazo 14/12"), status chips ("Conectado", "Ativo"). */
export function Tag({ tone = "gray", className, ...props }: TagProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-2 rounded-m px-3 py-1 text-body-xss font-bold whitespace-nowrap",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
