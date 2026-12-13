// The hand-drawn arrow from the 404's handwritten aside to the mascot's head (PRD 0007
// req. 8), as in the design's artboard. Decorative.

export function HandArrow({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="120"
      height="90"
      viewBox="0 0 120 90"
      className={className}
    >
      <path
        d="M8 8 C 40 10, 70 30, 96 70"
        fill="none"
        stroke="var(--color-black)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M80 66 L97 72 L99 54"
        fill="none"
        stroke="var(--color-black)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
