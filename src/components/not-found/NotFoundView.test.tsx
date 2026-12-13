import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { NotFoundView, notFoundCopy } from "./NotFoundView";

describe("NotFoundView", () => {
  it("has one heading that reads as one sentence, with 'Erro 404' right before it", () => {
    render(<NotFoundView />);
    const headings = screen.getAllByRole("heading");
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("Desculpa, mas não tem nada aqui.");
    expect(screen.getByRole("heading", { level: 1, name: "Desculpa, mas não tem nada aqui." }));
    expect(headings[0].previousElementSibling).toHaveTextContent("Erro 404");
    expect(headings[0].previousElementSibling).toHaveClass("sr-only");
  });

  it("offers the way back to the board and to the home page", () => {
    render(<NotFoundView />);
    expect(screen.getByRole("link", { name: "Voltar ao quadro" })).toHaveAttribute(
      "href",
      "/quadro",
    );
    expect(screen.getByRole("link", { name: "Ir para a página inicial" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: "Pinbox" })).toHaveAttribute("href", "/");
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });

  it("says the paragraph in words, and hides the decoration from screen readers", () => {
    const { container } = render(<NotFoundView />);
    expect(screen.getByText(notFoundCopy.text)).toBeInTheDocument();
    // The mascot, the "404" post-its, the aside, the arrow and the header label.
    expect(container.querySelector('img[src="/mascot/mascote-404.svg"]')).toHaveAttribute(
      "alt",
      "",
    );
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    const digits = container.querySelectorAll("svg[data-digit]");
    expect([...digits].map((svg) => svg.getAttribute("data-digit")).join("")).toBe("404");
    expect(digits[0].closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText(/juro que procurei/).closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText(notFoundCopy.label)).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps 'post-its…' on one line", () => {
    render(<NotFoundView />);
    expect(screen.getByText("post-its…")).toHaveClass("whitespace-nowrap");
  });

  it("passes axe as a whole page, landmarks included", async () => {
    const { container } = render(<NotFoundView />);
    const main = within(container).getByRole("main");
    expect(main).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});
