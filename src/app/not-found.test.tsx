import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// next/font only works inside a Next build: the variables' class names are enough here.
vi.mock("./not-found-fonts", () => ({ displayFontVariables: "font-vars" }));

const { default: NotFound, metadata } = await import("./not-found");

describe("root not-found page", () => {
  it("is titled for the tab (the layout adds · Pinbox)", () => {
    expect(metadata.title).toBe("Página não encontrada");
    // Next adds noindex to 404s itself; the page doesn't add a second tag (D175).
    expect(metadata.robots).toBeUndefined();
  });

  it("renders the page inside the fonts' variables, with no session needed", () => {
    const { container } = render(<NotFound />);
    expect(container.firstElementChild).toHaveClass("font-vars");
    expect(
      screen.getByRole("heading", { level: 1, name: "Desculpa, mas não tem nada aqui." }),
    ).toBeInTheDocument();
  });
});
