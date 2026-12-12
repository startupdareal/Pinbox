import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import type { ConnectionResult } from "@/server/llm/connection";
import {
  LlmConnectionSection,
  type ConnectionAction,
  type SavedConnection,
} from "./LlmConnectionSection";

const connected: SavedConnection = {
  provider: "ANTHROPIC",
  model: "claude-opus-5-5",
  baseUrl: null,
  deployment: null,
  apiKeyLast4: "wxyz",
  status: "CONNECTED",
  lastErrorMessage: null,
};

function setup(
  saved: SavedConnection | null = null,
  results: { test?: ConnectionResult; save?: ConnectionResult } = {},
) {
  const testAction = vi.fn<ConnectionAction>(
    async () => results.test ?? { ok: true as const, model: "m" },
  );
  const saveAction = vi.fn<ConnectionAction>(
    async () => results.save ?? { ok: true as const, model: "m" },
  );
  render(<LlmConnectionSection saved={saved} testAction={testAction} saveAction={saveAction} />);
  const section = screen.getByRole("region", { name: "Conexão com IA (LLM)" });
  return { testAction, saveAction, section, user: userEvent.setup() };
}

const sent = (action: { mock: { calls: [FormData][] } }) =>
  Object.fromEntries(action.mock.calls[0][0].entries());

describe("LlmConnectionSection", () => {
  it("starts as Não configurado, with every feature waiting", () => {
    const { section } = setup();
    expect(within(section).getByRole("status")).toHaveTextContent("Não configurado");
    expect(within(section).getAllByText("Aguardando conexão")).toHaveLength(4);
    expect(within(section).getByRole("combobox", { name: "Provedor" })).toHaveValue("ANTHROPIC");
  });

  it("shows a saved connection as Conectado, with features Ativo and the key masked", () => {
    const { section } = setup(connected);
    expect(within(section).getByRole("status")).toHaveTextContent("Conectado");
    expect(within(section).getAllByText("Ativo")).toHaveLength(4);
    expect(within(section).getByLabelText("Modelo")).toHaveValue("claude-opus-5-5");
    const key = within(section).getByLabelText("Chave de API");
    expect(key).toHaveValue("");
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveAttribute("placeholder", "••••••••wxyz (deixe em branco para manter)");
  });

  it.each([
    ["ANTHROPIC", ["Modelo", "Chave de API"], []],
    [
      "AZURE_OPENAI",
      ["Implantação (deployment)", "Endereço do servidor", "Chave de API"],
      ["Modelo"],
    ],
    ["OLLAMA", ["Modelo", "Endereço do servidor", "Chave de API (opcional)"], []],
    ["OPENAI_COMPATIBLE", ["Modelo", "Endereço do servidor", "Chave de API (opcional)"], []],
    ["GEMINI", ["Modelo", "Chave de API"], ["Endereço do servidor"]],
  ])("shows the right fields for %s", async (provider, shown, hidden) => {
    const { section, user } = setup();
    await user.selectOptions(within(section).getByRole("combobox", { name: "Provedor" }), provider);
    for (const label of shown) expect(within(section).getByLabelText(label)).toBeInTheDocument();
    for (const label of hidden) expect(within(section).queryByLabelText(label)).toBeNull();
  });

  it("doesn't carry the saved key hint over to another provider", async () => {
    const { section, user } = setup(connected);
    await user.selectOptions(within(section).getByRole("combobox", { name: "Provedor" }), "OPENAI");
    expect(within(section).getByLabelText("Chave de API")).toHaveAttribute("placeholder", "sk-…");
    expect(within(section).getByLabelText("Modelo")).toHaveValue("");
  });

  it("Testar conexão sends the form and reports success without saving", async () => {
    const { section, user, testAction, saveAction } = setup();
    await user.type(within(section).getByLabelText("Modelo"), "claude-opus-5-5");
    await user.type(within(section).getByLabelText("Chave de API"), "sk-ant-TEST");
    await user.click(within(section).getByRole("button", { name: "Testar conexão" }));

    await waitFor(() =>
      expect(within(section).getByText(/Tudo certo: o modelo respondeu/)).toBeInTheDocument(),
    );
    expect(sent(testAction)).toEqual({
      provider: "ANTHROPIC",
      model: "claude-opus-5-5",
      apiKey: "sk-ant-TEST",
    });
    expect(saveAction).not.toHaveBeenCalled();
  });

  it("Salvar conexão saves, confirms, and clears the key field", async () => {
    const { section, user, saveAction } = setup();
    await user.type(within(section).getByLabelText("Modelo"), "claude-opus-5-5");
    const key = within(section).getByLabelText("Chave de API");
    await user.type(key, "sk-ant-TEST");
    await user.click(within(section).getByRole("button", { name: "Salvar conexão" }));

    await waitFor(() => expect(within(section).getByText(/Conexão salva/)).toBeInTheDocument());
    expect(saveAction).toHaveBeenCalledOnce();
    expect(key).toHaveValue("");
  });

  it("explains a failed save in plain pt-BR and says nothing was saved (D8)", async () => {
    const { section, user } = setup(null, {
      save: { ok: false, kind: "AUTH", message: "A chave de API não foi aceita." },
    });
    await user.click(within(section).getByRole("button", { name: "Salvar conexão" }));
    await waitFor(() =>
      expect(
        within(section).getByText("A chave de API não foi aceita. A conexão não foi salva."),
      ).toBeInTheDocument(),
    );
  });

  it("keeps password managers from filling the server address and the key", () => {
    // Chrome saved the model as a "username" with the key and filled both back in.
    const { section } = setup({ ...connected, provider: "OLLAMA", model: "gemma4" });
    const key = within(section).getByLabelText("Chave de API (opcional)");
    expect(key).toHaveAttribute("autocomplete", "new-password");
    for (const field of [
      within(section).getByLabelText("Modelo"),
      within(section).getByLabelText("Endereço do servidor"),
      key,
    ]) {
      expect(field).toHaveAttribute("data-1p-ignore", "true");
      expect(field).toHaveAttribute("data-lpignore", "true");
      expect(field).toHaveAttribute("data-bwignore", "true");
    }
    expect(within(section).getByLabelText("Endereço do servidor")).toHaveAttribute(
      "autocomplete",
      "off",
    );
    expect(key.closest("form")).toHaveAttribute("autocomplete", "off");
  });

  it("after a failed save, names the saved connection that stays in use", async () => {
    // The "Conectado" tag and the edited fields otherwise read as if it saved.
    const { section, user } = setup(
      { ...connected, provider: "OLLAMA", model: "llama3.1", apiKeyLast4: null },
      { save: { ok: false, kind: "UNREACHABLE", message: "O servidor demorou demais." } },
    );
    await user.clear(within(section).getByLabelText("Modelo"));
    await user.type(within(section).getByLabelText("Modelo"), "qwen3.8");
    await user.click(within(section).getByRole("button", { name: "Salvar conexão" }));
    await waitFor(() =>
      expect(
        within(section).getByText(
          "O servidor demorou demais. A conexão não foi salva: continua valendo a anterior (Local (Ollama) · llama3.1).",
        ),
      ).toBeInTheDocument(),
    );
  });

  it.each([
    ["OLLAMA", true],
    ["OPENAI_COMPATIBLE", true],
    ["ANTHROPIC", false],
  ] as const)(
    "while testing %s, warns that a local model can be slow: %s",
    async (provider, warns) => {
      let finish!: (r: ConnectionResult) => void;
      const testAction = vi.fn<ConnectionAction>(
        () => new Promise<ConnectionResult>((resolve) => (finish = resolve)),
      );
      render(<LlmConnectionSection saved={null} testAction={testAction} saveAction={vi.fn()} />);
      const user = userEvent.setup();
      await user.selectOptions(screen.getByRole("combobox", { name: "Provedor" }), provider);
      await user.click(screen.getByRole("button", { name: "Testar conexão" }));
      const hint = screen.queryByText(/Modelos locais podem levar mais de um minuto/);
      expect(hint !== null).toBe(warns);
      // Settle it: a pending async transition would hold later tests' transitions too.
      finish({ ok: true, model: "m" });
      await waitFor(() => expect(screen.queryByText(/Testando a conexão/)).toBeNull());
    },
  );

  it("never submits by GET, so a typed key can't reach the URL", () => {
    const { section } = setup();
    expect(section.querySelector("form")).toHaveAttribute("method", "post");
  });

  it("puts field errors on their fields", async () => {
    const { section, user } = setup(null, {
      test: { ok: false, fieldErrors: { model: "Informe o nome do modelo." } },
    });
    await user.click(within(section).getByRole("button", { name: "Testar conexão" }));
    const model = await within(section).findByLabelText("Modelo");
    await waitFor(() => expect(model).toHaveAccessibleDescription(/Informe o nome do modelo/));
    expect(model).toHaveAttribute("aria-invalid", "true");
    expect(within(section).getByText("Confira os campos destacados.")).toBeInTheDocument();
  });

  it("shows Testando… and disables both buttons while a test runs", async () => {
    let finish!: (r: ConnectionResult) => void;
    const testAction = vi.fn<ConnectionAction>(
      () => new Promise<ConnectionResult>((resolve) => (finish = resolve)),
    );
    render(<LlmConnectionSection saved={null} testAction={testAction} saveAction={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Testar conexão" }));

    expect(screen.getByRole("status")).toHaveTextContent("Testando…");
    expect(screen.getByRole("button", { name: "Testar conexão" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Salvar conexão" })).toBeDisabled();
    finish({ ok: true, model: "m" });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Não configurado"));
  });

  it("shows the Erro chip with the saved reason (D8)", () => {
    const { section } = setup({
      ...connected,
      status: "ERROR",
      lastErrorMessage: "A chave de API não foi aceita.",
    });
    const chip = within(section).getByRole("status");
    expect(chip).toHaveTextContent("Erro");
    expect(chip).toHaveClass("bg-error");
    expect(within(section).getByText("A chave de API não foi aceita.")).toBeInTheDocument();
    expect(within(section).getAllByText("Aguardando conexão")).toHaveLength(4);
  });

  it("shows the privacy notice (PRD req. 62)", () => {
    const { section } = setup();
    expect(
      within(section).getByText(/o texto dos e-mails é enviado ao provedor escolhido/),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    setup(connected);
    await expectNoAxeViolations(document.body);
  });
});
