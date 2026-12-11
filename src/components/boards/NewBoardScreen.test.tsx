import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { NewBoardScreen } from "./NewBoardScreen";

const box = () => screen.getByRole("textbox", { name: "O que estamos organizando aqui?" });
const build = () => screen.getByRole("button", { name: "Montar quadro" });

describe("NewBoardScreen (PRD req. 42)", () => {
  it("asks the question, with the box, the ideas and a disabled button", async () => {
    const { container } = render(<NewBoardScreen onBuild={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "O que estamos organizando aqui?",
    );
    expect(box()).toHaveAttribute("maxlength", "500");
    expect(box()).toHaveAccessibleDescription(/Escreva com suas palavras.*Até 500 caracteres\./);
    expect(screen.getByText("0/500")).toBeInTheDocument();
    expect(build()).toBeDisabled();
    expect(screen.getByText("O Pinbox só organiza. Nada muda no seu Gmail.")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("fills the box from an idea, and counts", async () => {
    render(<NewBoardScreen onBuild={vi.fn()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Fechar as renovações de contrato até o fim do ano" }),
    );
    expect(box()).toHaveValue("Fechar as renovações de contrato até o fim do ano");
    expect(screen.getByText("49/500")).toBeInTheDocument();
    expect(build()).toBeEnabled();
  });

  it("explains a goal under 10 characters without calling the server", async () => {
    const onBuild = vi.fn();
    render(<NewBoardScreen onBuild={onBuild} />);
    await userEvent.type(box(), "Mudança");
    await userEvent.click(build());
    expect(screen.getByRole("alert")).toHaveTextContent("Escreva pelo menos 10 caracteres.");
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(onBuild).not.toHaveBeenCalled();
    // Typing clears it.
    await userEvent.type(box(), " de casa");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends the goal, and shows the server's answer", async () => {
    const onBuild = vi.fn().mockResolvedValue({ error: "Use no máximo 500 caracteres." });
    render(<NewBoardScreen onBuild={onBuild} />);
    await userEvent.type(box(), "Acompanhar a mudança de casa");
    await userEvent.click(build());
    expect(onBuild).toHaveBeenCalledWith("Acompanhar a mudança de casa");
    expect(await screen.findByRole("alert")).toHaveTextContent("Use no máximo 500 caracteres.");
  });

  it("says so when the action fails", async () => {
    render(<NewBoardScreen onBuild={vi.fn().mockRejectedValue(new Error("offline"))} />);
    await userEvent.type(box(), "Acompanhar a mudança de casa");
    await userEvent.click(build());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível montar o quadro. Tente de novo.",
    );
  });
});
