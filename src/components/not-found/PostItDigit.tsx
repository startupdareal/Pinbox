import type { CSSProperties } from "react";

// One post-it of the 404's "404" (PRD 0007 req. 7.1), drawn as in the design's artboard: a
// square with a 3 px black outline and a white folded corner, the digit in Permanent Marker
// as SVG text so it scales with the square. Inline, so the fold stays crisp at any size.
// Decorative: the page says "Erro 404" in words for screen readers.

const FILL = { lime: "var(--color-primary)", orange: "var(--color-secondary)" } as const;

export function PostItDigit({
  digit,
  color,
  rotate,
  offsetY,
  className,
}: {
  digit: string;
  color: keyof typeof FILL;
  /** Degrees; negative tilts to the left. */
  rotate: number;
  /** Pixels; negative moves it up. */
  offsetY: number;
  /** Sets the size (the square is as wide as it is tall). */
  className?: string;
}) {
  const style: CSSProperties = {
    transform: `translateY(${offsetY}px) rotate(${rotate}deg)`,
    filter: "drop-shadow(0 14px 18px rgba(0, 0, 0, 0.12))",
  };
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="-4 -4 176 176"
      className={`flex-none overflow-visible ${className ?? ""}`}
      style={style}
      data-digit={digit}
    >
      <path
        d="M0 0H168V128L128 168H0Z"
        fill={FILL[color]}
        stroke="var(--color-black)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M168 128H128V168Z"
        fill="var(--color-white)"
        stroke="var(--color-black)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <text
        x="80"
        y="128"
        textAnchor="middle"
        fontSize="128"
        fill="var(--color-black)"
        style={{ fontFamily: "var(--font-marker)" }}
      >
        {digit}
      </text>
    </svg>
  );
}
