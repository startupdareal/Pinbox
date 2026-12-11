import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { LoginCta } from "./LoginCta";
import { CAN, LoginView, NEVER } from "./LoginView";

function renderLogin(action = vi.fn()) {
  render(<LoginView action={action} />);
  return action;
}

describe("LoginView", () => {
  it("has the design's headline", () => {
    renderLogin();
    expect(
      screen.getByRole("heading", { level: 1, name: "Sua caixa de entrada, resumida em post-its" }),
    ).toBeInTheDocument();
  });

  it("says what Pinbox can and never does before sign-in (PRD req. 6)", () => {
    renderLogin();
    const section = screen.getByRole("region", { name: "O que o Pinbox pode fazer com seu Gmail" });
    const can = within(section).getByRole("heading", { name: "Ele pode" }).nextElementSibling!;
    const never = within(section).getByRole("heading", { name: "Ele nunca" }).nextElementSibling!;

    expect(
      within(can as HTMLElement)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([...CAN]);
    expect(
      within(never as HTMLElement)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([...NEVER]);
    expect(section).toHaveTextContent("gmail.readonly");
  });

  it("covers every action the PRD says Pinbox never takes", () => {
    const text = NEVER.join(" ").toLowerCase();
    for (const verb of [
      "envia",
      "responde",
      "encaminha",
      "exclui",
      "arquiva",
      "move",
      "etiquetas",
      "marca como lido",
    ]) {
      expect(text).toContain(verb);
    }
  });

  it("submits the sign-in form with the Google button", async () => {
    const action = renderLogin();
    const button = screen.getByRole("button", { name: "Entrar com Google" });
    expect(button).toHaveAttribute("type", "submit");

    await userEvent.click(button);
    expect(action).toHaveBeenCalledOnce();
  });

  it("explains the three steps as an ordered list", () => {
    renderLogin();
    const steps = screen.getByRole("list", { name: "Como funciona" });
    expect(steps.tagName).toBe("OL");
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
  });

  it("hides decoration from screen readers", () => {
    const { container } = render(<LoginView action={vi.fn()} />);
    // The sample notes are decoration: their text mustn't be read out as content.
    const sample = within(container).getByText("A Northwind quer um sim para a renovação");
    expect(sample.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("explains a declined Gmail permission and offers to try again (PRD req. 5)", () => {
    render(
      <LoginView action={vi.fn()} cta={<LoginCta action={vi.fn()} problem="gmail-declined" />} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("O Pinbox precisa ler seu Gmail");
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toHaveAttribute(
      "type",
      "submit",
    );
  });

  it("says Gmail was disconnected and its data is being deleted (task 10.2)", () => {
    render(
      <LoginView
        action={vi.fn()}
        cta={<LoginCta action={vi.fn()} problem={null} disconnected />}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Gmail desconectado");
    expect(screen.getByRole("status")).toHaveTextContent("está apagando os post-its");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Entrar com Google" })).toBeInTheDocument();
  });

  it("shows no notice and the normal label without a problem", () => {
    renderLogin();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Entrar com Google" })).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(<LoginView action={vi.fn()} />);
    await expectNoAxeViolations(container);
  });
});

describe("GoogleSignInButton", () => {
  it("uses the full-color G, hidden from screen readers, and a submit type", () => {
    render(<GoogleSignInButton />);
    const button = screen.getByRole("button", { name: "Entrar com Google" });
    expect(button).toHaveAttribute("type", "submit");

    const fills = [...button.querySelectorAll("path[fill]")].map((p) => p.getAttribute("fill"));
    expect(fills).toEqual(["#EA4335", "#4285F4", "#FBBC05", "#34A853"]);
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("can show a pending label", () => {
    render(<GoogleSignInButton disabled>Abrindo o Google…</GoogleSignInButton>);
    expect(screen.getByRole("button", { name: "Abrindo o Google…" })).toBeDisabled();
  });
});
