import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ContactRow } from "@/lib/contacts";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ContactsScreen } from "./ContactsScreen";

const contacts: ContactRow[] = [
  {
    id: "c1",
    name: "Dana Reyes",
    email: "dana@northwind.example",
    company: "Northwind",
    lastEmail: "Hoje",
    threads: 12,
    openTopic: { title: "Renovação do 1º tri", threadId: "t1" },
    status: { kind: "WAITING_ON_YOU", label: "Esperando por você" },
  },
  {
    id: "c2",
    name: null,
    email: "locacao@harbor.example",
    company: "Harbor",
    lastEmail: "07/12",
    threads: 3,
    openTopic: null,
    status: { kind: "DEADLINE", label: "Prazo 31/12" },
  },
  {
    id: "c3",
    name: "Lena Fischer",
    email: "lena@fischerdesign.example",
    company: "Fischer Design",
    lastEmail: "Ontem",
    threads: 4,
    openTopic: null,
    status: { kind: "UP_TO_DATE", label: "Em dia" },
  },
];

const rows = () => screen.getAllByRole("row").slice(1);
const rowNames = () => rows().map((r) => within(r).getByRole("rowheader").textContent);

describe("ContactsScreen (PRD req. 37–40)", () => {
  it("shows every column, as on the design", async () => {
    const { container } = render(<ContactsScreen contacts={contacts} />);
    expect(screen.getByRole("heading", { level: 1, name: "Contatos" })).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Contato",
      "Empresa",
      "Último e-mail",
      "Conversas",
      "Assunto em aberto",
      "Status",
    ]);
    expect(
      within(rows()[0])
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["Northwind", "Hoje", "12", "Renovação do 1º tri", "Esperando por você"]);
    expect(within(rows()[0]).getByRole("rowheader")).toHaveTextContent(
      "DRDana Reyesdana@northwind.example",
    );
    // Without a name, the address alone.
    expect(within(rows()[1]).getByRole("rowheader")).toHaveTextContent("LOlocacao@harbor.example");
    expect(screen.getByRole("link", { name: "Renovação do 1º tri" })).toHaveAttribute(
      "href",
      "/conversa/t1",
    );
    // The table scrolls sideways inside a region keyboard users can focus (req. 40).
    expect(screen.getByRole("region", { name: "Contatos" })).toHaveAttribute("tabindex", "0");
    await expectNoAxeViolations(container);
  });

  it("keeps each address on one line, since the table scrolls (10.7)", () => {
    render(<ContactsScreen contacts={contacts} />);
    expect(screen.getByText("dana@northwind.example")).toHaveClass("whitespace-nowrap");
    expect(screen.getByRole("table")).toHaveClass("min-w-[1040px]", "nav:min-w-[900px]");
  });

  it("filters by status, with counts", async () => {
    render(<ContactsScreen contacts={contacts} />);
    const filters = within(screen.getByRole("group", { name: "Filtrar contatos" }));
    expect(filters.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Todos · 3",
      "Esperando por você · 1",
      "Prazos · 1",
      "Precisa de ação · 0",
      "Aguardando resposta · 0",
      "Sem contato · 0",
      "Em dia · 1",
    ]);
    await userEvent.click(filters.getByRole("button", { name: "Prazos · 1" }));
    expect(filters.getByRole("button", { name: "Prazos · 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(rowNames()).toEqual(["LOlocacao@harbor.example"]);
    await userEvent.click(filters.getByRole("button", { name: "Precisa de ação · 0" }));
    expect(screen.getByText("Nenhum contato com este status.")).toBeInTheDocument();
  });

  it("searches name, company and topic as the user types", async () => {
    render(<ContactsScreen contacts={contacts} />);
    const search = screen.getByRole("searchbox", { name: "Buscar contatos" });
    await userEvent.type(search, "renovacao");
    expect(rowNames()).toEqual(["DRDana Reyesdana@northwind.example"]);
    expect(screen.getByRole("status")).toHaveTextContent("1 contato");
    await userEvent.clear(search);
    await userEvent.type(search, "fischer");
    expect(rowNames()).toEqual(["LFLena Fischerlena@fischerdesign.example"]);
    await userEvent.type(search, " xyz");
    expect(screen.getByText("Nenhum contato encontrado para “fischer xyz”.")).toBeInTheDocument();
  });

  it("explains an empty list", () => {
    render(<ContactsScreen contacts={[]} />);
    expect(screen.getByText(/Nenhum contato ainda/)).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});

describe("Aguardando resposta (PRD 0005 req. 32)", () => {
  const tomas: ContactRow = {
    id: "c4",
    name: "Tomás Ibarra",
    email: "tomas@northwind.example",
    company: "Northwind",
    lastEmail: "03/12",
    threads: 2,
    openTopic: { title: "Proposta de renovação", threadId: "t9" },
    status: { kind: "AWAITING_REPLY", label: "Aguardando resposta" },
  };

  it("shows a white chip with a border, its filter, and links the topic", async () => {
    const { container } = render(<ContactsScreen contacts={[...contacts, tomas]} />);
    const filters = within(screen.getByRole("group"));
    await userEvent.click(filters.getByRole("button", { name: "Aguardando resposta · 1" }));
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain("Tomás Ibarra");
    const row = within(rows()[0]);
    expect(row.getByText("Aguardando resposta", { selector: "span" })).toHaveClass(
      "border",
      "border-black",
    );
    expect(row.getByRole("link", { name: "Proposta de renovação" })).toHaveAttribute(
      "href",
      "/conversa/t9",
    );
    await expectNoAxeViolations(container);
  });
});
