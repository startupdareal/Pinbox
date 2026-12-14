import type { ReactNode } from "react";

/** A #F9F9F9 tile: label, a 40 px value (D163), one line under it (PRD 0006 §6). */
export function Tile({
  label,
  value,
  line,
}: {
  label: string;
  /** A string, or a hidden value with its tooltip (req. 10). */
  value: ReactNode;
  line: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-m bg-gray-300 p-6">
      <span className="text-body-s font-medium">{label}</span>
      <span className="font-display text-[40px] leading-[1.3] font-bold">{value}</span>
      <span className="text-body-s">{line}</span>
    </div>
  );
}

/** A block of the page: heading, one line of explanation, then its content. */
export function Block({
  id,
  title,
  text,
  children,
}: {
  id: string;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-display text-content-l">
          {title}
        </h2>
        <p className="text-body-s">{text}</p>
      </div>
      {children}
    </section>
  );
}
