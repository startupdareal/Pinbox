import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BoardNote } from "@/lib/board";
import { expectNoAxeViolations } from "../../../tests/axe";
import { CustomBoardScreen } from "./CustomBoardScreen";

const GOAL = "Fechar as renovações de contrato até o fim do ano";

function note(id: string, title: string, overrides: Partial<BoardNote> = {}): BoardNote {
  return {
    id,
    threadId: `0193a1b2-0000-7000-8000-00000000000${id}`,
    category: "NEEDS_REPLY",
    actionKind: null,
    title,
    summary: "Resumo.",
    task: null,
    dueDate: null,
    sortAt: "2026-12-10T10:00:00.000Z",
    messageCount: 2,
    sender: { name: "Dana Reyes", email: "dana@northwind.example", company: "Northwind" },
    people: [],
    failed: false,
    resolved: false,
    time: { conversationChars: 0, savedChars: 0, cardChars: 0 },
    ...overrides,
  };
}

const props = {
  name: "Renovações de contrato",
  goal: GOAL,
  timeZone: "America/Sao_Paulo",
  tilt: false,
  now: "2026-12-10T13:00:00.000Z",
};

describe("CustomBoardScreen (PRD req. 44, 48)", () => {
  it("shows the tag, name, goal, how many emails were found and the notes", async () => {
    const { container } = render(
      <CustomBoardScreen
        {...props}
        notes={[
          note("1", "A Northwind quer um sim para a renovação"),
          note("2", "Aviso de renovação do aluguel", {
            category: "DEADLINE",
            dueDate: "2026-12-31",
          }),
        ]}
        actions={<button type="button">Editar objetivo</button>}
      />,
    );
    expect(screen.getByText("Quadro personalizado")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Renovações de contrato");
    expect(screen.getByText(GOAL).closest("p")).toHaveTextContent(`Objetivo: ${GOAL}`);
    expect(screen.getByText(/O Pinbox encontrou/)).toHaveTextContent(
      "O Pinbox encontrou 2 e-mails ligados a esse objetivo e vai fixar aqui os novos que chegarem.",
    );
    const list = screen.getByRole("list");
    expect(
      within(list)
        .getAllByRole("article")
        .map((a) => within(a).getByRole("heading", { level: 3 }).textContent),
    ).toEqual(["A Northwind quer um sim para a renovação", "Aviso de renovação do aluguel"]);
    expect(
      within(list).getByRole("link", { name: "A Northwind quer um sim para a renovação" }),
    ).toHaveAttribute("href", "/conversa/0193a1b2-0000-7000-8000-000000000001");
    expect(screen.getByRole("button", { name: "Editar objetivo" })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("says 1 e-mail", () => {
    render(<CustomBoardScreen {...props} notes={[note("1", "Só uma")]} />);
    expect(screen.getByText("1 e-mail")).toBeInTheDocument();
  });

  it("explains an empty board (req. 48)", async () => {
    const { container } = render(<CustomBoardScreen {...props} notes={[]} />);
    expect(
      screen.getByRole("heading", { name: "Nenhum e-mail ligado a esse objetivo por enquanto" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/o Pinbox fixa o post-it aqui automaticamente/)).toBeInTheDocument();
    expect(screen.queryByText(/O Pinbox encontrou/)).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});
