import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SuggestionActions, SuggestionCard, SuggestionStart } from "@/lib/board-suggestions";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ToastProvider } from "../ui/Toast";

const replace = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  useSearchParams: () => search,
  usePathname: () => "/quadro",
}));

const { LockedSuggestBoards, SuggestBoards } = await import("./SuggestBoards");

const BATCH = "0193c0de-0000-7000-8000-000000000001";
const cards: SuggestionCard[] = [
  {
    id: "s1",
    name: "Renovação Northwind",
    reason: "Proposta para o Tomás: 3 post-its",
    position: 1,
  },
  { id: "s2", name: "Fischer Design", reason: "Orçamento e NDA: 2 post-its", position: 2 },
];

function fakeActions(overrides: Partial<SuggestionActions> = {}): SuggestionActions {
  return {
    request: vi.fn(async () => ({ state: "ready" as const, batchId: BATCH, cards })),
    poll: vi.fn(async () => ({ state: "running" as const })),
    seen: vi.fn(async () => {}),
    accept: vi.fn(async (id: string) => ({
      ok: true as const,
      boardId: "b1",
      name: cards.find((c) => c.id === id)!.name,
    })),
    dismiss: vi.fn(async () => ({ ok: true as const })),
    undo: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  };
}

function show(actions: SuggestionActions | null) {
  render(
    <ToastProvider>
      <SuggestBoards actions={actions} />
    </ToastProvider>,
  );
}

const trigger = () => screen.getByRole("button", { name: /Sugerir quadros/ });
const panel = () => document.getElementById(trigger().getAttribute("aria-controls")!)!;

beforeEach(() => {
  search = new URLSearchParams();
  replace.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("the button (PRD 0008 req. 1–3)", () => {
  it("links to the board with the panel open, from any other page", () => {
    show(null);
    const link = screen.getByRole("link", { name: "Sugerir quadros IA" });
    expect(link).toHaveAttribute("href", "/quadro?sugerir=1");
    expect(link).toHaveClass("min-h-12", "rounded-m", "bg-white", "text-button-m");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(within(link).getByText("IA")).toHaveClass("bg-cta", "text-white", "font-bold");
  });

  it("is a button controlling the panel on the board, closed at first", () => {
    show(fakeActions());
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(panel()).not.toBeVisible();
    expect(panel()).toHaveAttribute("aria-live", "polite");
  });
});

describe("the panel (req. 5–11)", () => {
  it("shows the loading text, then the cards, the labels and the footer", async () => {
    let finish!: () => void;
    const actions = fakeActions({
      request: vi.fn(
        () =>
          new Promise<SuggestionStart>((resolve) => {
            finish = () => resolve({ state: "ready", batchId: BATCH, cards });
          }),
      ),
    });
    show(actions);
    await userEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(within(panel()).getByText("Procurando temas nos seus post-its…")).toBeInTheDocument();
    await act(async () => finish());

    expect(within(panel()).getByText("Renovação Northwind")).toHaveClass(
      "font-bold",
      "text-body-s",
    );
    expect(within(panel()).getByText("Proposta para o Tomás: 3 post-its")).toHaveClass(
      "text-body-xss",
    );
    const create = screen.getByRole("button", { name: "Criar o quadro Renovação Northwind" });
    const dismiss = screen.getByRole("button", {
      name: "Agora não: dispensar a sugestão Renovação Northwind",
    });
    expect(create).toHaveTextContent("Criar");
    expect(create).toHaveClass("bg-primary", "whitespace-nowrap");
    expect(dismiss).toHaveTextContent("Agora não");
    expect(dismiss).toHaveClass("underline", "whitespace-nowrap");
    expect(
      within(panel()).getByText(
        "Sugestões a partir dos seus post-its. Nada é criado sem você confirmar.",
      ),
    ).toBeInTheDocument();
    // Shown once (req. 23).
    expect(actions.seen).toHaveBeenCalledExactlyOnceWith(["s1", "s2"]);
  });

  it.each([
    [
      "too_few",
      { state: "too_few" as const },
      "Ainda há poucos post-its para sugerir quadros. Volte quando seu quadro tiver mais conversas.",
    ],
    [
      "limit",
      { state: "limit" as const },
      "Você já pediu sugestões muitas vezes hoje. Tente amanhã.",
    ],
    [
      "no theme",
      { state: "ready" as const, batchId: BATCH, cards: [] },
      "Sem novas sugestões por agora. Tente de novo quando chegarem mais e-mails.",
    ],
    ["no AI", { state: "no_llm" as const }, "Não deu para sugerir agora."],
  ])("shows the %s state with the footer", async (_name, start, text) => {
    show(fakeActions({ request: vi.fn(async () => start) }));
    await userEvent.click(trigger());
    expect(await within(panel()).findByText(text)).toBeInTheDocument();
    expect(within(panel()).getByText(/Nada é criado sem você confirmar/)).toBeInTheDocument();
  });

  it("polls every 1.5 s until the cards are ready", async () => {
    vi.useFakeTimers();
    const poll = vi
      .fn<SuggestionActions["poll"]>()
      .mockResolvedValueOnce({ state: "running" })
      .mockResolvedValueOnce({ state: "ready", cards });
    show(
      fakeActions({
        request: vi.fn(async () => ({ state: "queued" as const, batchId: BATCH })),
        poll,
      }),
    );
    fireEvent.click(trigger());
    await act(() => vi.advanceTimersByTimeAsync(1_499));
    expect(poll).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(poll).toHaveBeenCalledWith(BATCH);
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(within(panel()).getByText("Renovação Northwind")).toBeInTheDocument();
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it("gives up after 30 s, and Tentar de novo asks again", async () => {
    vi.useFakeTimers();
    const actions = fakeActions({
      request: vi.fn(async () => ({ state: "queued" as const, batchId: BATCH })),
    });
    show(actions);
    fireEvent.click(trigger());
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(within(panel()).getByText("Procurando temas nos seus post-its…")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(within(panel()).getByText("Não deu para sugerir agora.")).toBeInTheDocument();
    expect(actions.poll).toHaveBeenCalledTimes(20);
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(actions.request).toHaveBeenCalledTimes(2);
  });

  it("shows the error when the job failed", async () => {
    show(
      fakeActions({
        request: vi.fn(async () => ({ state: "queued" as const, batchId: BATCH })),
        poll: vi.fn(async () => ({ state: "failed" as const })),
      }),
    );
    await userEvent.click(trigger());
    expect(
      await within(panel()).findByText("Não deu para sugerir agora.", {}, { timeout: 3_000 }),
    ).toBeInTheDocument();
  });

  it("stops polling when the panel closes (req. 10)", async () => {
    vi.useFakeTimers();
    const actions = fakeActions({
      request: vi.fn(async () => ({ state: "queued" as const, batchId: BATCH })),
    });
    show(actions);
    fireEvent.click(trigger());
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(panel()).not.toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(actions.poll).toHaveBeenCalledTimes(1);
  });

  it("Criar: the card goes, focus moves to the next Criar, and the toast offers Desfazer", async () => {
    const actions = fakeActions({
      undo: vi.fn(async () => ({ ok: false as const, reason: "not_found" as const })),
    });
    show(actions);
    await userEvent.click(trigger());
    await userEvent.click(
      await screen.findByRole("button", { name: "Criar o quadro Renovação Northwind" }),
    );
    expect(actions.accept).toHaveBeenCalledWith("s1");
    expect(within(panel()).queryByText("Renovação Northwind")).toBeNull();
    expect(screen.getByRole("button", { name: "Criar o quadro Fischer Design" })).toHaveFocus();
    expect(screen.getByText('Quadro "Renovação Northwind" criado.')).toBeInTheDocument();
    expect(screen.getByText("A IA já separou os post-its dele.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(actions.undo).toHaveBeenCalledWith("s1");
    expect(await screen.findByText("Não foi possível desfazer.")).toBeInTheDocument();
    // The card doesn't come back (req. 20).
    expect(within(panel()).queryByText("Renovação Northwind")).toBeNull();
  });

  it("Agora não on the last card shows the empty text and focuses the button", async () => {
    const actions = fakeActions({
      request: vi.fn(async () => ({ state: "ready" as const, batchId: BATCH, cards: [cards[0]] })),
    });
    show(actions);
    await userEvent.click(trigger());
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Agora não: dispensar a sugestão Renovação Northwind",
      }),
    );
    expect(actions.dismiss).toHaveBeenCalledWith("s1");
    expect(within(panel()).getByText(/Sem novas sugestões por agora/)).toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    // No toast, no undo (req. 21).
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("Esc doesn't close it: it isn't a dialog (req. 11)", async () => {
    show(fakeActions());
    await userEvent.click(trigger());
    await userEvent.keyboard("{Escape}");
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
  });

  it("opens from ?sugerir=1 and takes it out of the address (req. 3, D212)", async () => {
    search = new URLSearchParams("sugerir=1&dias=3");
    const actions = fakeActions();
    show(actions);
    expect(await within(panel()).findByText("Renovação Northwind")).toBeInTheDocument();
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(actions.request).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/quadro?dias=3", { scroll: false });
  });

  it("has no axe violations with the cards open", async () => {
    show(fakeActions());
    await userEvent.click(trigger());
    await screen.findByText("Fischer Design");
    await expectNoAxeViolations(document.body);
  });
});

describe("locked (PRD 0010 req. 14–15, D244)", () => {
  function showLocked(supportEmail: string | null = "ajuda@pinbox.app") {
    return render(<LockedSuggestBoards supportEmail={supportEmail} />);
  }

  it("is gray with a padlock, named as locked, and never opens a panel", async () => {
    const { container } = showLocked();
    const button = screen.getByRole("button", {
      name: "Sugerir quadros, bloqueado: desativado na sua conta",
    });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("title", "Desativado na sua conta");
    expect(button).toHaveClass("bg-gray-400", "text-[#595959]");
    expect(button).not.toHaveClass("shadow-[0_4px_16px_rgba(0,0,0,0.06)]");
    expect(button).not.toHaveAttribute("aria-expanded");
    expect(within(button).queryByText("IA")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("shows and hides why, with suporte as a link", async () => {
    showLocked();
    const button = screen.getByRole("button", { name: /Sugerir quadros, bloqueado/ });
    fireEvent.click(button);
    const note = screen.getByText(/A sugestão de quadros está desativada na sua conta\./);
    expect(note).toHaveAttribute("aria-live", "polite");
    expect(note).toHaveTextContent(
      "A sugestão de quadros está desativada na sua conta. Fale com o suporte do Pinbox para reativar.",
    );
    expect(within(note).getByRole("link", { name: "suporte" })).toHaveAttribute(
      "href",
      "mailto:ajuda@pinbox.app",
    );
    expect(button).toHaveAccessibleDescription(/desativada na sua conta/);
    fireEvent.click(button);
    expect(screen.queryByText(/A sugestão de quadros está desativada/)).toBeNull();
  });

  it("keeps suporte as plain words without a support e-mail", () => {
    showLocked(null);
    fireEvent.click(screen.getByRole("button", { name: /Sugerir quadros, bloqueado/ }));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(/Fale com o suporte do Pinbox/)).toBeInTheDocument();
  });

  it("drops ?sugerir=1 without asking (req. 15)", () => {
    search = new URLSearchParams("sugerir=1&filtro=aguardando");
    showLocked();
    expect(replace).toHaveBeenCalledWith("/quadro?filtro=aguardando", { scroll: false });
    expect(screen.queryByRole("region")).toBeNull();
    search = new URLSearchParams();
  });
});
