import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { BoardBuilding } = await import("./BoardBuilding");

const GOAL = "Acompanhar a mudança de apartamento em janeiro";

afterEach(() => {
  vi.useRealTimers();
  refresh.mockClear();
});

describe("BoardBuilding (task 9.2)", () => {
  it("says the board is being built, with the goal, and checks again every 5 s", async () => {
    vi.useFakeTimers();
    const { container } = render(<BoardBuilding boardId="b1" goal={GOAL} failed={false} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Montando seu quadro…");
    expect(screen.getByRole("status")).toHaveTextContent(/últimos 30 dias/);
    expect(screen.getByText(GOAL)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(5000));
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });

  it("explains a failed build and links to the AI connection, without polling", async () => {
    vi.useFakeTimers();
    render(<BoardBuilding boardId="b1" goal={GOAL} failed />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Não foi possível montar o quadro",
    );
    expect(screen.getByRole("link", { name: "Ir para Configurações" })).toHaveAttribute(
      "href",
      "/configuracoes#conexao-ia",
    );
    act(() => vi.advanceTimersByTime(20000));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("builds again from a failed state", async () => {
    const onRetry = vi.fn().mockResolvedValue({ ok: true });
    render(<BoardBuilding boardId="b1" goal={GOAL} failed onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onRetry).toHaveBeenCalledWith("b1");
    expect(refresh).toHaveBeenCalled();
  });
});
