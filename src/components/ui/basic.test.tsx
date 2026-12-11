import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { GearIcon } from "../icons";
import { Button, buttonClasses } from "./Button";
import { Chip } from "./Chip";
import { IconButton } from "./IconButton";
import { Tag } from "./Tag";

describe("Button", () => {
  it("is type=button by default, so it never submits a form by accident", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button>Testar conexão</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Testar conexão" });
    expect(button).toHaveAttribute("type", "button");
    button.click();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("can still submit when asked", () => {
    render(<Button type="submit">Salvar</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "submit");
  });

  it("applies the variant and size", () => {
    render(
      <Button variant="cta" size="s">
        Montar quadro
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toHaveClass("bg-cta", "text-white", "h-11");
  });

  it("doesn't fire onClick when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Montar quadro
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("exposes its classes for links styled as buttons", () => {
    expect(buttonClasses({ variant: "lime" })).toContain("bg-primary");
    expect(buttonClasses()).toContain("h-12");
  });

  it("has no axe violations", async () => {
    const { container } = render(<Button>Ver ignorados</Button>);
    await expectNoAxeViolations(container);
  });
});

describe("IconButton", () => {
  it("names the button with its label, as aria-label and tooltip", () => {
    render(<IconButton label="Configurações" icon={<GearIcon />} />);
    const button = screen.getByRole("button", { name: "Configurações" });
    expect(button).toHaveAttribute("title", "Configurações");
    expect(button).toHaveAttribute("type", "button");
  });

  it("is a 44 px square (PRD touch target)", () => {
    render(<IconButton label="Criar quadro personalizado" icon={<GearIcon />} variant="lime" />);
    expect(screen.getByRole("button")).toHaveClass("size-11", "bg-primary");
  });

  it("hides the icon from screen readers", () => {
    render(<IconButton label="Configurações" icon={<GearIcon />} />);
    const svg = screen.getByRole("button").querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });

  it("has no axe violations", async () => {
    const { container } = render(<IconButton label="Mais ações" icon={<GearIcon />} />);
    await expectNoAxeViolations(container);
  });
});

describe("Tag and Chip", () => {
  it("renders a tag with its tone", () => {
    render(<Tag tone="orange">Prazo 14/12</Tag>);
    expect(screen.getByText("Prazo 14/12")).toHaveClass("bg-secondary", "text-black");
  });

  it("uses black text on the error tone (D8)", () => {
    render(<Tag tone="error">Erro</Tag>);
    expect(screen.getByText("Erro")).toHaveClass("bg-error", "text-black");
  });

  it("renders a chip as a list item when asked", async () => {
    const { container } = render(
      <ul>
        <Chip as="li">Newsletters · 58</Chip>
      </ul>,
    );
    expect(screen.getByRole("listitem")).toHaveTextContent("Newsletters · 58");
    await expectNoAxeViolations(container);
  });
});
