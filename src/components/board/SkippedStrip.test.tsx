import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { SkippedStrip } from "./SkippedStrip";

const none = { NEWSLETTER: 0, NOTIFICATION: 0, RECEIPT: 0, PROMOTION: 0, OTHER: 0 };

describe("SkippedStrip (PRD req. 28)", () => {
  it("shows the total, a chip per reason with skipped mail, and Ver ignorados", async () => {
    const { container } = render(
      <SkippedStrip
        byReason={{ ...none, NEWSLETTER: 58, NOTIFICATION: 47, RECEIPT: 21, PROMOTION: 8 }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "134 e-mails ficaram fora do quadro" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Newsletters · 58",
      "Notificações · 47",
      "Recibos · 21",
      "Promoções · 8",
    ]);
    expect(screen.getByRole("link", { name: "Ver ignorados" })).toHaveAttribute(
      "href",
      "/quadro/ignorados",
    );
    await expectNoAxeViolations(container);
  });

  it("says one e-mail in the singular", () => {
    render(<SkippedStrip byReason={{ ...none, OTHER: 1 }} />);
    expect(
      screen.getByRole("heading", { name: "1 e-mail ficou fora do quadro" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Outros · 1")).toBeInTheDocument();
  });

  it("isn't shown when nothing was skipped", () => {
    const { container } = render(<SkippedStrip byReason={none} />);
    expect(container).toBeEmptyDOMElement();
  });
});
