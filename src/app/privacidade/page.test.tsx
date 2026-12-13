import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import PrivacyPage from "./page";

describe("/privacidade (PRD 0006 req. 32, D158)", () => {
  it("says what support can see, and that every access is recorded", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacidade" })).toBeInTheDocument();
    const team = screen.getByRole("region", { name: "O que a equipe do Pinbox vê" });
    expect(team).toHaveTextContent(
      "nome, e-mail, a situação das conexões com o Gmail e com a IA, e contagens de uso",
    );
    expect(team).toHaveTextContent("Nunca o conteúdo dos seus e-mails.");
    expect(team).toHaveTextContent("Cada acesso a esses dados fica registrado.");
  });

  it("repeats the promises the app makes", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("region", { name: "Só leitura do Gmail" })).toHaveTextContent(
      "gmail.readonly",
    );
    expect(screen.getByRole("region", { name: "Só leitura do Gmail" })).toHaveTextContent(
      "envia, responde ou encaminha",
    );
    expect(screen.getByRole("region", { name: "Sem rastreamento" })).toHaveTextContent(
      "nem cookies de rastreamento",
    );
    expect(screen.getByRole("link", { name: "Voltar para a página inicial" })).toHaveAttribute(
      "href",
      "/entrar",
    );
  });

  it("has no axe violations", async () => {
    const { container } = render(<PrivacyPage />);
    await expectNoAxeViolations(container);
  });
});
