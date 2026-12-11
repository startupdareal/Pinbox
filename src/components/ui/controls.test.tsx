import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { Select } from "./Select";
import { Switch } from "./Switch";
import { TextArea } from "./TextArea";
import { TextField } from "./TextField";

describe("Switch", () => {
  function Row({ initial = true }: { initial?: boolean }) {
    const [on, setOn] = useState(initial);
    return (
      <div>
        <span id="k-reply">Precisa responder</span>
        <Switch labelledBy="k-reply" checked={on} onCheckedChange={setOn} />
      </div>
    );
  }

  it("is a switch named by its visible label, with aria-checked", () => {
    render(<Row />);
    const toggle = screen.getByRole("switch", { name: "Precisa responder" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("has a 44 px tall touch target around the 32 px track (PRD §6)", () => {
    render(<Row />);
    expect(screen.getByRole("switch")).toHaveClass("h-11", "w-14");
  });

  it("toggles on click and with the keyboard", async () => {
    const user = userEvent.setup();
    render(<Row />);
    const toggle = screen.getByRole("switch");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");

    toggle.focus();
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("reports the new value without changing it itself (controlled)", async () => {
    const onChange = vi.fn();
    render(<Switch label="Inclinar post-its" checked={false} onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole("switch", { name: "Inclinar post-its" }));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  });

  it("doesn't toggle when disabled", async () => {
    const onChange = vi.fn();
    render(<Switch label="Para saber" checked disabled onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("has no axe violations", async () => {
    const { container } = render(<Row />);
    await expectNoAxeViolations(container);
  });
});

describe("TextField", () => {
  it("is labelled and described by its hint", () => {
    render(
      <TextField label="Chave de API" type="password" hint="Fica guardada com criptografia." />,
    );
    const input = screen.getByLabelText("Chave de API");
    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAccessibleDescription("Fica guardada com criptografia.");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("marks errors invalid and reads the error first", () => {
    render(
      <TextField label="Modelo" hint="Ex.: claude-sonnet-5-5" error="Modelo não encontrado." />,
    );
    const input = screen.getByLabelText("Modelo");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Modelo não encontrado. Ex.: claude-sonnet-5-5");
  });

  it("passes input props through and accepts typing", async () => {
    render(
      <TextField label="Endereço do servidor" type="url" placeholder="http://localhost:11434" />,
    );
    const input = screen.getByLabelText("Endereço do servidor");
    await userEvent.type(input, "http://ollama:11434");
    expect(input).toHaveValue("http://ollama:11434");
    expect(input).toHaveAttribute("placeholder", "http://localhost:11434");
  });

  it("gives two fields different ids", () => {
    render(
      <>
        <TextField label="Modelo" />
        <TextField label="Chave" />
      </>,
    );
    expect(screen.getByLabelText("Modelo").id).not.toBe(screen.getByLabelText("Chave").id);
  });

  it("has no axe violations, with and without an error", async () => {
    const { container } = render(
      <>
        <TextField label="Modelo" hint="Nome do modelo" />
        <TextField label="Chave de API" error="Chave inválida." surface="white" />
      </>,
    );
    await expectNoAxeViolations(container);
  });
});

describe("Select", () => {
  const options = [
    { value: "EVERY_15_MIN", label: "A cada 15 minutos" },
    { value: "HOURLY", label: "A cada hora" },
    { value: "TWICE_DAILY", label: "Duas vezes por dia" },
  ];

  it("is a labelled native select with the options", async () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Atualizar o quadro"
        options={options}
        defaultValue="HOURLY"
        onChange={(e) => onChange(e.target.value)}
      />,
    );
    const select = screen.getByLabelText("Atualizar o quadro");
    expect(select.tagName).toBe("SELECT");
    expect(select).toHaveValue("HOURLY");
    expect(screen.getAllByRole("option")).toHaveLength(3);

    await userEvent.selectOptions(select, "TWICE_DAILY");
    expect(onChange).toHaveBeenCalledWith("TWICE_DAILY");
  });

  it("hides the arrow icon from screen readers and has no axe violations", async () => {
    const { container } = render(<Select label="Idioma dos resumos" options={options} />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await expectNoAxeViolations(container);
  });
});

describe("TextArea", () => {
  it("is labelled, keeps maxLength and counts characters", async () => {
    render(
      <TextArea label="O que estamos organizando aqui?" maxLength={500} minLength={10} showCount />,
    );
    const box = screen.getByLabelText("O que estamos organizando aqui?");
    expect(box).toHaveAttribute("maxlength", "500");
    expect(screen.getByText("0/500")).toBeInTheDocument();

    await userEvent.type(box, "Minha mudança");
    expect(screen.getByText("13/500")).toBeInTheDocument();
  });

  it("counts a controlled value", () => {
    render(<TextArea label="Objetivo" value="abc" onChange={() => {}} maxLength={500} showCount />);
    expect(screen.getByText("3/500")).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <TextArea label="Objetivo" hint="Entre 10 e 500 caracteres." maxLength={500} showCount />,
    );
    await expectNoAxeViolations(container);
  });
});
