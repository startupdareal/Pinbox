import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { Tooltip } from "./Tooltip";

function show() {
  return render(
    <Tooltip label="Resolvido">
      <button type="button" aria-label="Marcar como resolvido">
        ✓
      </button>
    </Tooltip>,
  );
}

describe("Tooltip (PRD 0002 req. 11)", () => {
  it("describes its control and shows on hover", async () => {
    const { container } = show();
    const button = screen.getByRole("button", { name: "Marcar como resolvido" });
    expect(button).toHaveAccessibleDescription("Resolvido");
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveClass("hidden", "bg-black", "text-white", "text-[12px]");
    await userEvent.hover(button);
    expect(tip).toHaveClass("block");
    await userEvent.unhover(button);
    expect(tip).toHaveClass("hidden");
    await expectNoAxeViolations(container);
  });

  it("shows on keyboard focus and hides on Esc", async () => {
    show();
    await userEvent.tab();
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveClass("block");
    await userEvent.keyboard("{Escape}");
    expect(tip).toHaveClass("hidden");
    await userEvent.tab();
    expect(tip).toHaveClass("hidden");
  });
});
