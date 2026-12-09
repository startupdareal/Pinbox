/**
 * Joins class names, skipping falsy values. Deliberately doesn't "merge" conflicting
 * Tailwind classes: merge libraries don't know our custom tokens (text-body-s is a size,
 * text-black a color) and can silently drop one. Keep base and override classes apart.
 */
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
