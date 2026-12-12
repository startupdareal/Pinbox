import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BoardNote } from "@/lib/board";
import { MAX_TILT, Note, noteTilt, senderLine } from "./Note";

const NOW = new Date("2026-12-10T15:00:00Z"); // 12:00 in São Paulo
const TZ = "America/Sao_Paulo";

function note(overrides: Partial<BoardNote> = {}): BoardNote {
  return {
    id: "n1",
    threadId: "0193a1b2-0000-7000-8000-000000000001",
    category: "NEEDS_REPLY",
    actionKind: null,
    title: "A Northwind quer um sim para a renovação",
    summary: "A Dana pediu que você confirme o upgrade de 3 licenças.",
    task: null,
    dueDate: null,
    sortAt: "2026-12-10T13:00:00.000Z",
    messageCount: 5,
    sender: { name: "Dana Reyes", email: "dana@northwind.example", company: "Northwind" },
    people: [],
    failed: false,
    resolved: false,
    time: { conversationChars: 0, savedChars: 0, cardChars: 0 },
    ...overrides,
  };
}

const show = (n: BoardNote, tilt = false) =>
  render(<Note note={n} now={NOW} timeZone={TZ} tilt={tilt} />);

describe("Note (PRD req. 25)", () => {
  it("shows what the design's note shows", () => {
    show(note());
    const article = screen.getByRole("article", {
      name: "A Northwind quer um sim para a renovação",
    });
    const inNote = within(article);
    expect(inNote.getByText("Precisa responder")).toBeInTheDocument();
    expect(inNote.getByText("há 2 h")).toHaveAttribute("datetime", "2026-12-10T13:00:00.000Z");
    expect(inNote.getByRole("heading", { level: 3 })).toHaveTextContent(
      "A Northwind quer um sim para a renovação",
    );
    expect(inNote.getByText(/confirme o upgrade/)).toBeInTheDocument();
    expect(inNote.getByText("DR")).toHaveAttribute("aria-hidden", "true");
    expect(inNote.getByText("Dana Reyes · Northwind")).toBeInTheDocument();
    expect(inNote.getByText("5 e-mails na conversa")).toBeInTheDocument();
    expect(inNote.queryByText(/A fazer:/)).not.toBeInTheDocument();
  });

  it("makes the whole card a link to the conversation through its title (PRD 0002 req. 10)", () => {
    show(note());
    const link = screen.getByRole("link", {
      name: "A Northwind quer um sim para a renovação",
    });
    expect(link).toHaveAttribute("href", "/conversa/0193a1b2-0000-7000-8000-000000000001");
    expect(link.closest("h3")).not.toBeNull();
    // The link's ::after covers the card; hover and focus show on the card.
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    const card = screen.getByRole("article");
    expect(card).toHaveClass("relative", "hover:shadow-note-hover");
    expect(card.className).toContain("has-[a:focus-visible]:outline-3");
    expect(screen.queryByText("Ler resumo")).toBeNull();
  });

  it.each([
    ["NEEDS_REPLY", "bg-note-reply", "Precisa responder"],
    ["NEEDS_ACTION", "bg-note-action", "Precisa de ação"],
    ["DEADLINE", "bg-note-deadline", "Prazo"],
    ["GOOD_TO_KNOW", "bg-note-fyi", "Para saber"],
  ] as const)("colors a %s note and tags it", (category, bg, tag) => {
    show(note({ category }));
    expect(screen.getByRole("article")).toHaveClass(bg);
    expect(screen.getByText(tag)).toBeInTheDocument();
  });

  it("tags a deadline with its date", () => {
    show(note({ category: "DEADLINE", dueDate: "2026-12-14" }));
    expect(screen.getByText("Prazo 14/12")).toBeInTheDocument();
  });

  it("tags Needs action with its kind (D9) and shows the task", () => {
    show(
      note({
        category: "NEEDS_ACTION",
        actionKind: "FORM",
        task: "preencher o formulário de inscrição",
      }),
    );
    expect(screen.getByText("Formulário")).toBeInTheDocument();
    expect(screen.getByText("A fazer: preencher o formulário de inscrição")).toBeInTheDocument();
  });

  it("shows the address when the sender has no name, and no company", () => {
    show(
      note({
        messageCount: 1,
        sender: { name: null, email: "financeiro@acme.example", company: null },
      }),
    );
    expect(screen.getByText("financeiro@acme.example")).toBeInTheDocument();
    expect(screen.getByText("FI")).toBeInTheDocument();
    expect(screen.getByText("1 e-mail")).toBeInTheDocument();
  });

  it("says the summary failed on the fallback note (req. 19)", () => {
    show(note({ category: "GOOD_TO_KNOW", failed: true, summary: "" }));
    expect(screen.getByText("Não foi possível resumir")).toBeInTheDocument();
  });

  it("puts the buttons in the footer above the link, and shows resolved notes faded and flat", () => {
    render(
      <Note
        note={note({ resolved: true })}
        now={NOW}
        timeZone={TZ}
        tilt
        actions={<button>Reabrir</button>}
      />,
    );
    const button = screen.getByRole("button", { name: "Reabrir" });
    expect(button.parentElement).toHaveClass("relative", "z-10");
    const card = screen.getByRole("article");
    expect(card).toHaveClass("opacity-85");
    expect(card.style.getPropertyValue("--note-tilt")).toBe("0deg");
  });
});

describe("tilt (D14)", () => {
  it("leans by the thread's angle, and not at all when switched off", () => {
    const n = note();
    const { unmount } = show(n, true);
    const angle = noteTilt(n.threadId);
    expect(screen.getByRole("article").style.getPropertyValue("--note-tilt")).toBe(`${angle}deg`);
    expect(screen.getByRole("article")).toHaveClass("motion-reduce:rotate-0");
    unmount();
    show(n, false);
    expect(screen.getByRole("article").style.getPropertyValue("--note-tilt")).toBe("0deg");
  });

  it("gives each thread a stable, small, non-zero angle that varies between threads", () => {
    const angles = Array.from({ length: 200 }, (_, i) => noteTilt(`thread-${i}`));
    for (const angle of angles) {
      expect(Math.abs(angle)).toBeGreaterThan(0);
      expect(Math.abs(angle)).toBeLessThanOrEqual(MAX_TILT);
    }
    expect(noteTilt("thread-1")).toBe(noteTilt("thread-1"));
    expect(new Set(angles).size).toBeGreaterThan(10);
    expect(angles.some((a) => a < 0) && angles.some((a) => a > 0)).toBe(true);
  });
});

describe("senderLine", () => {
  it("joins name and company, trimming a blank name", () => {
    expect(senderLine({ name: "Marco", email: "m@x.com", company: "Lindqvist" })).toBe(
      "Marco · Lindqvist",
    );
    expect(senderLine({ name: "  ", email: "m@x.com", company: null })).toBe("m@x.com");
  });
});
