import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { ConversationAside, userRepliesLine } from "./ConversationAside";

const base = {
  category: "NEEDS_REPLY" as const,
  people: [
    { name: "Dana Reyes", email: "dana@northwind.com", company: "Northwind" },
    { name: "Tomás Ibarra", email: "tomas@northwind.com", company: null },
    { name: null, email: "faturas@northwind.com", company: null },
  ],
  userReplies: 1,
  whyFlagged: ["Uma pergunta direta para você", "Um prazo com mudança de preço"],
  gmailUrl: "https://mail.google.com/mail/u/0/#all/18c1abc",
};

const region = (name: string) => screen.queryByRole("region", { name });

describe("ConversationAside (PRD req. 34)", () => {
  it("lists the people with their company, or their address, and the user last", async () => {
    const { container } = render(<ConversationAside conversation={base} />);
    const people = within(region("Pessoas nesta conversa")!).getAllByRole("listitem");
    expect(people.map((li) => li.textContent)).toEqual([
      "DRDana ReyesNorthwind",
      "TITomás Ibarratomas@northwind.com",
      "FAfaturas@northwind.com",
      "VCVocê1 resposta nesta conversa",
    ]);
    expect(screen.getByRole("link", { name: "Ver todos os contatos" })).toHaveAttribute(
      "href",
      "/contatos",
    );
    await expectNoAxeViolations(container);
  });

  it("counts the user's replies", () => {
    expect(userRepliesLine(0)).toBe("Nenhuma resposta sua nesta conversa");
    expect(userRepliesLine(1)).toBe("1 resposta nesta conversa");
    expect(userRepliesLine(3)).toBe("3 respostas nesta conversa");
  });

  it("explains why the note is on the board", () => {
    render(<ConversationAside conversation={base} />);
    expect(
      within(region("Por que está no seu quadro")!)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(base.whyFlagged);
  });

  it("says why a skipped thread was left out, and hides the reasons when there are none", () => {
    const { unmount } = render(
      <ConversationAside conversation={{ ...base, category: "SKIPPED" }} />,
    );
    expect(region("Por que ficou fora do quadro")).toBeInTheDocument();
    unmount();
    render(<ConversationAside conversation={{ ...base, whyFlagged: [] }} />);
    expect(region("Por que está no seu quadro")).toBeNull();
  });

  it("opens the thread in Gmail in a new tab, safely", () => {
    render(<ConversationAside conversation={base} />);
    const link = screen.getByRole("link", { name: /Ver os e-mails originais no Gmail/ });
    expect(link).toHaveAttribute("href", base.gmailUrl);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAccessibleName("Ver os e-mails originais no Gmail (abre em uma nova aba)");
  });
});
