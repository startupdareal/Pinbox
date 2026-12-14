import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { CAN, HEADER_LABEL, HERO_LABEL, LandingHeroCta, LandingView, NEVER } from "./LandingView";

// The landing page at /entrar (PRD 0003). The video's behavior is in LandingVideo.test.

function renderLanding(action = vi.fn(), cta?: React.ReactNode) {
  const view = render(<LandingView action={action} cta={cta} />);
  return { action, ...view };
}

function follows(later: Element, earlier: Element): boolean {
  return Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe("LandingView", () => {
  it("has the new headline, and headings in order", () => {
    renderLanding();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("Recupere o controle da sua inbox.");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Soa familiar?",
      "Do caos ao quadro em três passos",
      "E o quadro continua trabalhando por você",
      "Seus e-mails continuam seus.",
      "Sua inbox não precisa ser um segundo emprego.",
    ]);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Continue com o Google",
      "A IA lê por você",
      "Você resolve e segue",
      "Quem ainda não respondeu",
      "Agenda que se monta sozinha",
      "Quadros sugeridos pela IA",
      "Cada minuto, na ponta do lápis",
    ]);
  });

  it("keeps the H1's last words together", () => {
    renderLanding();
    // "inbox." never sits alone on a line (req. 6).
    expect(screen.getByText("sua inbox.")).toHaveClass("whitespace-nowrap");
  });

  it("says what Pinbox can and never does before sign-in (PRD 0001 req. 6)", () => {
    renderLanding();
    const can = screen.getByRole("list", { name: "O Pinbox pode" });
    const never = screen.getByRole("list", { name: "O Pinbox nunca" });
    const items = (list: HTMLElement) =>
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent?.replace(/^ · /, ""));
    expect(items(can)).toEqual([...CAN]);
    // v5 (PRD 0005 req. 40): the sent emails, for "Aguardando resposta"; NEVER is unchanged.
    expect(items(can)).toEqual([
      "Ler e-mails para resumi-los",
      "Ver remetentes e destinatários para montar os contatos",
      "Ler os e-mails que você enviou para saber quem ainda não respondeu",
    ]);
    expect(NEVER).toHaveLength(3);
    expect(items(never)).toEqual([...NEVER]);
    const trust = screen.getByRole("region", { name: "Seus e-mails continuam seus." });
    expect(trust).toHaveTextContent("Permissão pedida: somente leitura do Gmail (gmail.readonly)");
    expect(trust).toContainElement(can);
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

  it("links the privacy page from the footer (PRD 0006 req. 32, D158)", () => {
    renderLanding();
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Privacidade" })).toHaveAttribute(
      "href",
      "/privacidade",
    );
  });

  it("shows the trust items as decided (D58, D60)", () => {
    renderLanding();
    const trust = screen.getByRole("region", { name: "Seus e-mails continuam seus." });
    expect(trust).toHaveTextContent("Nada muda no seu Gmail sem a sua confirmação.");
    expect(trust).toHaveTextContent("Você escolhe a IA. Use o provedor que preferir.");
    expect(trust).not.toHaveTextContent("própria máquina");
  });

  it("has three Google buttons, labeled as designed, each submitting the form", async () => {
    const { action } = renderLanding();
    const header = within(screen.getByRole("banner")).getByRole("button", { name: HEADER_LABEL });
    const others = screen.getAllByRole("button", { name: HERO_LABEL });
    expect(others).toHaveLength(2); // hero and final band
    for (const button of [header, ...others]) {
      expect(button).toHaveAttribute("type", "submit");
      await userEvent.click(button);
    }
    expect(action).toHaveBeenCalledTimes(3);
  });

  it("shows Abrindo o Google… only on the button that was clicked", async () => {
    const action = vi.fn(() => new Promise<void>(() => {}));
    renderLanding(action);
    await userEvent.click(screen.getByRole("button", { name: HEADER_LABEL }));
    expect(await screen.findByRole("button", { name: "Abrindo o Google…" })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: HERO_LABEL })).toHaveLength(2);
  });

  it("puts a sign-in problem directly above the hero buttons (req. 7)", () => {
    renderLanding(vi.fn(), <LandingHeroCta action={vi.fn()} problem="gmail-declined" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("O Pinbox precisa ler seu Gmail");
    const retry = screen.getByRole("button", { name: "Tentar de novo" });
    const watch = screen.getByRole("button", { name: "Ver em 1 minuto" });
    expect(retry).toHaveAttribute("type", "submit");
    // In the hero, after the subtitle and before both buttons.
    const hero = screen.getByRole("region", { name: "Recupere o controle da sua inbox." });
    expect(hero).toContainElement(alert);
    expect(follows(retry, alert) && follows(watch, alert)).toBe(true);
    expect(follows(alert, screen.getByText(/que você passa nos e-mails/))).toBe(true);
    // The final band keeps its own label.
    expect(screen.getAllByRole("button", { name: HERO_LABEL })).toHaveLength(1);
  });

  it("says Gmail was disconnected, above the hero buttons (task 10.2)", () => {
    renderLanding(vi.fn(), <LandingHeroCta action={vi.fn()} problem={null} disconnected />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Gmail desconectado");
    expect(status).toHaveTextContent("está apagando os post-its");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(follows(screen.getAllByRole("button", { name: HERO_LABEL })[0], status)).toBe(true);
  });

  it("shows no notice without a problem", () => {
    renderLanding();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("explains the three steps as an ordered list, each with a link into the video", () => {
    renderLanding();
    const steps = screen.getByRole("region", { name: "Do caos ao quadro em três passos" });
    const list = within(steps).getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Ver no vídeo · 0:18", "Ver no vídeo · 0:23", "Ver no vídeo · 0:32"]);
  });

  it("has four pains, the last about following up (PRD 0009 req. 11–13)", () => {
    renderLanding();
    const pains = screen.getByRole("region", { name: "Soa familiar?" });
    expect(pains).toHaveClass("bg-gray-400");
    const list = within(pains).getByRole("list");
    expect(list).toHaveClass("grid", "sm:grid-cols-2", "xl:grid-cols-4");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[3]).toHaveTextContent("“Mandei e esqueci de cobrar a resposta.”");
    expect(items[3]).toHaveTextContent(
      "Com o Pinbox, quem ainda não respondeu você aparece no quadro, com uma mensagem de cobrança pronta para copiar.",
    );
    expect(within(items[3]).getByText("Com o Pinbox,").tagName).toBe("STRONG");
  });

  it("adds the four feature cards between the steps and the trust section (req. 14–17)", () => {
    renderLanding();
    const more = screen.getByRole("region", { name: "E o quadro continua trabalhando por você" });
    expect(more).toHaveClass("bg-gray-400");
    expect(more).toHaveTextContent(
      "Depois do primeiro quadro, o Pinbox segue de olho na sua caixa.",
    );
    const steps = screen.getByRole("region", { name: "Do caos ao quadro em três passos" });
    const trust = screen.getByRole("region", { name: "Seus e-mails continuam seus." });
    expect(follows(more, steps) && follows(trust, more)).toBe(true);

    const list = within(more).getByRole("list");
    expect(list.tagName).toBe("UL");
    expect(list).toHaveClass("grid", "gap-6", "sm:grid-cols-2", "xl:grid-cols-4");
    const cards = within(list).getAllByRole("listitem");
    expect(
      cards.map((card) => [
        within(card).getByRole("heading", { level: 3 }).textContent,
        within(card).getByRole("button").textContent,
      ]),
    ).toEqual([
      ["Quem ainda não respondeu", "Ver no vídeo · 0:36"],
      ["Agenda que se monta sozinha", "Ver no vídeo · 0:41"],
      ["Quadros sugeridos pela IA", "Ver no vídeo · 0:45"],
      ["Cada minuto, na ponta do lápis", "Ver no vídeo · 0:50"],
    ]);
    expect(cards[0]).toHaveTextContent("O Pinbox não envia nada.");
    // Each link sits at the bottom of its card, so links in a row line up.
    for (const card of cards) expect(within(card).getByRole("button")).toHaveClass("mt-auto");
  });

  it("shows the Novo tags as plain text, only on the two new features (req. 17)", () => {
    renderLanding();
    const more = screen.getByRole("region", { name: "E o quadro continua trabalhando por você" });
    const cards = within(more).getAllByRole("listitem");
    const novo = within(cards[0]).getByText("Novo");
    const ai = within(cards[2]).getByText("Novo · IA");
    expect(novo).toHaveClass("bg-secondary");
    expect(ai).toHaveClass("bg-cta", "text-white");
    for (const tag of [novo, ai]) {
      expect(tag).not.toHaveAttribute("role");
      expect(tag).not.toHaveAttribute("aria-live");
    }
    expect(within(cards[1]).queryByText(/Novo/)).toBeNull();
    expect(within(cards[3]).queryByText(/Novo/)).toBeNull();
  });

  it("hides the feature icons from screen readers", () => {
    renderLanding();
    const more = screen.getByRole("region", { name: "E o quadro continua trabalhando por você" });
    const icons = more.querySelectorAll("svg");
    // Four tile icons and four play triangles.
    expect(icons).toHaveLength(8);
    for (const icon of icons) expect(icon.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("hides the decorative notes and icons from screen readers", () => {
    renderLanding();
    for (const text of ["142 e-mails → 6 post-its", "4h 52min economizadas no mês"]) {
      expect(screen.getByText(text).closest("[aria-hidden='true']")).not.toBeNull();
    }
  });

  it("drops the old tag and links nowhere, pinbox.app included (D62)", () => {
    const { container } = renderLanding();
    expect(screen.queryByText("Leva menos de 1 minuto")).toBeNull();
    // The privacy page (PRD 0006 D158) is the only link; nothing points to pinbox.app.
    const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/privacidade"]);
  });

  it("has no axe violations", async () => {
    const { container } = renderLanding(
      vi.fn(),
      <LandingHeroCta action={vi.fn()} problem="failed" />,
    );
    await expectNoAxeViolations(container);
  });
});
