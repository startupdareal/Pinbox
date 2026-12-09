import axe from "axe-core";
import { expect } from "vitest";

/**
 * Runs axe-core on a rendered component and fails with a readable list of violations.
 * - color-contrast is off: jsdom doesn't compute styles. Contrast is covered by
 *   src/lib/contrast.test.ts and the accessibility pass in 10.6.
 * - region is off: it checks that a whole page sits inside landmarks, which doesn't
 *   apply to one component rendered alone. Full pages are checked in 10.6.
 */
export async function expectNoAxeViolations(element: Element): Promise<void> {
  const results = await axe.run(element, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  const problems = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
  );
  expect(problems).toEqual([]);
}
