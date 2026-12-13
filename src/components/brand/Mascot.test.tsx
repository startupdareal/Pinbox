import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { MASCOT_POSES, Mascot, type MascotPose } from "./Mascot";

const POSES = Object.keys(MASCOT_POSES) as MascotPose[];

describe("Mascot", () => {
  it.each(POSES)("%s: describes the pose, in step with the file's own title", (pose) => {
    const { container } = render(<Mascot pose={pose} />);
    const img = container.querySelector("img")!;
    const { file, alt } = MASCOT_POSES[pose];
    expect(img).toHaveAttribute("alt", alt);
    expect(img).toHaveAttribute("src", `/mascot/${file}`);
    const svg = readFileSync(path.resolve(__dirname, "../../../public/mascot", file), "utf8");
    expect(/<title>([^<]*)<\/title>/.exec(svg)?.[1]).toBe(alt);
  });

  it("gives a decorative mascot an empty alt, so screen readers skip it", () => {
    const { container } = render(<Mascot pose="404" decorative />);
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps the file's ratio for any width, and the file's size by default", () => {
    const { container, rerender } = render(<Mascot pose="principal" size={200} />);
    let img = container.querySelector("img")!;
    expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual(["200", "260"]);
    rerender(<Mascot pose="avatar" />);
    img = container.querySelector("img")!;
    expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual(["284", "284"]);
  });

  it("loads lazily unless asked to load right away", () => {
    const { container, rerender } = render(<Mascot pose="principal" />);
    expect(container.querySelector("img")).toHaveAttribute("loading", "lazy");
    rerender(<Mascot pose="principal" eager />);
    expect(container.querySelector("img")).not.toHaveAttribute("loading", "lazy");
  });

  it("swaps the avatar for the post-it logo below 32 px", () => {
    const { container, rerender } = render(<Mascot pose="avatar" size={24} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Mascote do Pinbox" })).toBeInTheDocument();
    rerender(<Mascot pose="avatar" size={24} decorative />);
    expect(screen.queryByRole("img")).toBeNull();
    rerender(<Mascot pose="avatar" size={32} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/mascot/mascote-avatar.svg");
  });

  it("passes axe, described and decorative", async () => {
    const { container } = render(
      <div>
        <Mascot pose="sob-controle" size={160} />
        <Mascot pose="comemorando" size={160} decorative />
        <Mascot pose="avatar" size={24} />
      </div>,
    );
    await expectNoAxeViolations(container);
  });
});
