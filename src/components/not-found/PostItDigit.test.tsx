import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HandArrow } from "./HandArrow";
import { PostItDigit } from "./PostItDigit";

describe("PostItDigit", () => {
  it("draws the digit on a tilted, shifted post-it, hidden from screen readers", () => {
    const { container } = render(<PostItDigit digit="0" color="orange" rotate={4} offsetY={-10} />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg.style.transform).toBe("translateY(-10px) rotate(4deg)");
    expect(svg.querySelector("text")).toHaveTextContent("0");
    expect(svg.querySelector("text")!.style.fontFamily).toBe("var(--font-marker)");
    const [square, fold] = svg.querySelectorAll("path");
    expect(square).toHaveAttribute("fill", "var(--color-secondary)");
    expect(square).toHaveAttribute("stroke-width", "3");
    expect(fold).toHaveAttribute("fill", "var(--color-white)");
  });

  it("is lime for the 4s", () => {
    const { container } = render(<PostItDigit digit="4" color="lime" rotate={-7} offsetY={6} />);
    expect(container.querySelector("path")).toHaveAttribute("fill", "var(--color-primary)");
  });
});

describe("HandArrow", () => {
  it("is decorative", () => {
    const { container } = render(<HandArrow />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});
