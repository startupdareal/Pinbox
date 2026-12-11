import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { SegmentedControl } from "./SegmentedControl";

const options = [
  { value: 30, label: "30 dias" },
  { value: 7, label: "7 dias" },
  { value: 1, label: "1 dia" },
];

function Harness({ onChange }: { onChange: (value: number) => void }) {
  const [value, setValue] = useState(7);
  return (
    <SegmentedControl
      label="Ler e-mails dos últimos"
      options={options}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe("SegmentedControl (PRD 0002 req. 6–7)", () => {
  it("is a named radio group; only the chosen option is in the tab order", async () => {
    const view = render(<Harness onChange={() => {}} />);
    const group = screen.getByRole("radiogroup", { name: "Ler e-mails dos últimos" });
    const radios = screen.getAllByRole("radio");
    expect(group).toContainElement(radios[0]);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
    expect(radios[1]).toHaveClass("bg-black", "text-white", "min-h-11");
    expect(radios[0]).toHaveClass("bg-gray-400", "text-black");
    await expectNoAxeViolations(view.container);
  });

  it("chooses with a click, and with the arrow keys, Home and End (wrapping around)", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "30 dias" }));
    expect(onChange).toHaveBeenLastCalledWith(30);

    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(screen.getByRole("radio", { name: "1 dia" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith(30);
    await user.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith(1);
    await user.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith(30);
  });

  it("doesn't call onChange for the option already chosen", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.setup().click(screen.getByRole("radio", { name: "7 dias" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
