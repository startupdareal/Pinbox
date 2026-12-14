import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SkippedItem } from "@/server/queries/skipped";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { SkippedList } = await import("./SkippedList");
type SkippedListProps = import("./SkippedList").SkippedListProps;
const { ToastProvider } = await import("../ui/Toast");

const NOW = "2026-12-10T15:00:00.000Z";
const item = (
  n: number,
  reason: SkippedItem["reason"],
  o: Partial<SkippedItem> = {},
): SkippedItem => ({
  noteId: `0193a1b2-0000-7000-8000-00000000000${n}`,
  threadId: `t${n}`,
  subject: `Assunto ${n}`,
  sender: { name: `Remetente ${n}`, email: `r${n}@example.com` },
  reason,
  sortAt: `2026-12-0${n}T10:00:00.000Z`,
  ...o,
});
const items = [
  item(9, "NEWSLETTER", { subject: "Edição #142" }),
  item(8, "RECEIPT", { subject: "Recibo do pedido" }),
  item(7, "NEWSLETTER", {
    subject: "Digest semanal",
    sender: { name: null, email: "digest@example.org" },
  }),
];

function show(moveToBoard: SkippedListProps["moveToBoard"] = vi.fn(async () => ({ ok: true }))) {
  render(
    <ToastProvider>
      <SkippedList items={items} timeZone="America/Sao_Paulo" now={NOW} moveToBoard={moveToBoard} />
    </ToastProvider>,
  );
  return moveToBoard;
}

const rows = () =>
  screen.queryAllByRole("listitem").map((li) => within(li).getByRole("link").textContent);
const chip = (name: RegExp) => screen.getByRole("button", { name });

afterEach(() => refresh.mockClear());

describe("SkippedList (PRD req. 28, 31; D7)", () => {
  it("lists subject, sender, reason and date, newest first", async () => {
    const { baseElement } = render(
      <ToastProvider>
        <SkippedList items={items} timeZone="America/Sao_Paulo" now={NOW} moveToBoard={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Ignorados" })).toBeInTheDocument();
    expect(screen.getByText(/3 e-mails ficaram fora do quadro/)).toBeInTheDocument();
    expect(rows()).toEqual(["Edição #142", "Recibo do pedido", "Digest semanal"]);
    const first = within(screen.getAllByRole("listitem")[0]);
    expect(first.getByRole("link")).toHaveAttribute("href", "/conversa/t9");
    expect(first.getByText("Remetente 9 · r9@example.com")).toBeInTheDocument();
    expect(first.getByText("Newsletter")).toBeInTheDocument();
    expect(first.getByText("Ontem")).toBeInTheDocument();
    expect(
      within(screen.getAllByRole("listitem")[2]).getByText("digest@example.org"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Voltar ao quadro/ })).toHaveAttribute(
      "href",
      "/quadro",
    );
    await expectNoAxeViolations(baseElement);
  });

  it("filters by reason with counts", async () => {
    show();
    const group = screen.getByRole("group", { name: "Filtrar por motivo" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Todos · 3", "Newsletters · 2", "Recibos · 1"]);
    await userEvent.click(chip(/^Newsletters/));
    expect(chip(/^Newsletters/)).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toEqual(["Edição #142", "Digest semanal"]);
  });

  it("'Deveria estar no quadro' moves the row to the board and saves the click", async () => {
    const moveToBoard = show();
    await userEvent.click(
      screen.getByRole("button", { name: "Deveria estar no quadro: Recibo do pedido" }),
    );
    expect(moveToBoard).toHaveBeenCalledWith(items[1].noteId);
    expect(rows()).toEqual(["Edição #142", "Digest semanal"]);
    expect(await screen.findByText("Movido para o quadro.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
    // Focus goes to the next row's button.
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Deveria estar no quadro: Digest semanal" }),
    );
  });

  it("says where the note went when its category is switched off (D13)", async () => {
    show(vi.fn(async () => ({ ok: true, offCategory: "GOOD_TO_KNOW" as const })));
    await userEvent.click(
      screen.getByRole("button", { name: "Deveria estar no quadro: Recibo do pedido" }),
    );
    expect(
      await screen.findByText(
        "Movido para Para saber, que está desligado em Configurações. Ligue para ver no quadro.",
      ),
    ).toBeInTheDocument();
    expect(rows()).not.toContain("Recibo do pedido");
  });

  it("brings the row back and says so when saving fails", async () => {
    show(vi.fn(async () => ({ ok: false })));
    await userEvent.click(
      screen.getByRole("button", { name: "Deveria estar no quadro: Recibo do pedido" }),
    );
    expect(await screen.findByText("Não foi possível salvar. Tente de novo.")).toBeInTheDocument();
    expect(rows()).toContain("Recibo do pedido");
  });

  it("falls back to All when the last row of a reason leaves", async () => {
    show();
    await userEvent.click(chip(/^Recibos/));
    await userEvent.click(
      screen.getByRole("button", { name: "Deveria estar no quadro: Recibo do pedido" }),
    );
    expect(chip(/^Todos/)).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toEqual(["Edição #142", "Digest semanal"]);
  });

  it("says when nothing was skipped", () => {
    render(
      <ToastProvider>
        <SkippedList items={[]} timeZone="America/Sao_Paulo" now={NOW} moveToBoard={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText("Nenhum e-mail ficou fora do quadro.")).toBeInTheDocument();
    expect(screen.queryByRole("group")).toBeNull();
  });
});
