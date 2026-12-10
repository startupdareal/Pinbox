import { useId, type ReactNode } from "react";

/** One Settings group: an h2, optional help text, and its controls (design: Settings). */
export function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-content-l">
          {title}
        </h2>
        {description && <p className="text-body-s">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** The gray card that holds a list of switch rows. */
export function SwitchList({ children }: { children: ReactNode }) {
  return <ul className="rounded-m bg-gray-300 px-6">{children}</ul>;
}
