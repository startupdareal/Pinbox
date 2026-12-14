import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import type { BoardNote } from "@/lib/board";
import type { Contact } from "@/lib/features";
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

describe("the Aguardando post-it (PRD 0005 req. 11, 25)", () => {
  const cycle = (overrides: Partial<NonNullable<BoardNote["awaiting"]>> = {}) => ({
    state: "WAITING" as const,
    outcome: "OPEN" as const,
    sentAt: "2026-12-08T13:00:00.000Z",
    lastNudgeAt: null,
    dueAt: "2026-12-11T13:00:00.000Z",
    bouncedAt: null,
    autoReplyAt: null,
    waitFor: "a proposta revisada",
    recipient: { name: "Tomás Ibarra", email: "tomas@northwind.example", company: "Northwind" },
    nudgesInThread: 0,
    nudgesOffChannel: 0,
    gmailUrl: "https://mail.google.com/mail/?authuser=voce%40exemplo.com.br#all/abc",
    ...overrides,
  });
  const awaiting = (overrides: Partial<NonNullable<BoardNote["awaiting"]>> = {}) =>
    note({
      category: "AWAITING_REPLY",
      title: "Proposta revisada para a Northwind",
      messageCount: 1,
      awaiting: cycle(overrides),
    });
  const article = () => screen.getByRole("article", { name: "Proposta revisada para a Northwind" });

  it("is white with a dashed border and says what the user waits for", () => {
    render(<Note note={awaiting()} now={NOW} timeZone={TZ} tilt={false} onNudge={() => {}} />);
    const card = within(article());
    expect(article()).toHaveClass("bg-white", "border-dashed", "border-2");
    expect(article()).toHaveAttribute("data-state", "WAITING");
    expect(card.getByText("Aguardando")).toBeInTheDocument();
    expect(card.getByText("Enviado em 08/12")).toBeInTheDocument();
    expect(card.getByText("Aguardando: a proposta revisada")).toBeInTheDocument();
    expect(card.getByText("Para Tomás Ibarra · Northwind")).toBeInTheDocument();
    expect(card.getByText("1 e-mail")).toBeInTheDocument();
    expect(card.getByText("TI")).toHaveAttribute("aria-hidden", "true");
    const nudge = card.getByRole("button", {
      name: "Cobrar resposta: Proposta revisada para a Northwind",
    });
    expect(nudge).toHaveTextContent("Cobrar");
    expect(nudge).toHaveAttribute("aria-haspopup", "dialog");
    expect(nudge).toHaveClass("bg-gray-400", "h-11");
  });

  it("turns orange with a black Cobrar once it's time, and counts the follow-ups", () => {
    render(
      <Note
        note={awaiting({
          state: "DUE",
          sentAt: "2026-12-01T13:00:00.000Z",
          lastNudgeAt: "2026-12-04T13:00:00.000Z",
          nudgesInThread: 1,
          nudgesOffChannel: 1,
          autoReplyAt: "2026-12-01T14:00:00.000Z",
        })}
        now={NOW}
        timeZone={TZ}
        tilt={false}
        onNudge={() => {}}
      />,
    );
    const card = within(article());
    expect(card.getByText("Sem resposta há 6 dias")).toBeInTheDocument();
    expect(card.getByText("Cobrado em 04/12")).toBeInTheDocument();
    expect(card.getByText("Resposta automática em 01/12")).toBeInTheDocument();
    expect(card.getByText("1 e-mail · cobrado 2 vezes (fora do e-mail)")).toBeInTheDocument();
    expect(card.getByRole("button", { name: /^Cobrar resposta/ })).toHaveClass("bg-black");
  });

  it("has no Cobrar when bounced or resolved", () => {
    const { unmount } = render(
      <Note
        note={awaiting({ state: "UNDELIVERED", outcome: "BOUNCED" })}
        now={NOW}
        timeZone={TZ}
        tilt={false}
        onNudge={() => {}}
      />,
    );
    expect(within(article()).getByText("Não foi entregue")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Cobrar/ })).not.toBeInTheDocument();
    unmount();

    render(
      <Note
        note={{ ...awaiting({ state: null, outcome: "NO_ANSWER" }), resolved: true }}
        now={NOW}
        timeZone={TZ}
        tilt={false}
        onNudge={() => {}}
      />,
    );
    expect(within(article()).getByText("Sem resposta")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Cobrar/ })).not.toBeInTheDocument();
  });

  it("has no axe violations in each state: waiting, due, undelivered and resolved", async () => {
    for (const [overrides, resolved] of [
      [{ state: "WAITING" }, false],
      [{ state: "DUE" }, false],
      [{ state: "UNDELIVERED", outcome: "BOUNCED", bouncedAt: "2026-12-09T12:00:00.000Z" }, false],
      [{ state: null, outcome: "CLOSED_BY_USER" }, true],
    ] as const) {
      const { container, unmount } = render(
        <Note
          note={{ ...awaiting(overrides), resolved }}
          now={NOW}
          timeZone={TZ}
          tilt={false}
          onNudge={() => {}}
        />,
      );
      await expectNoAxeViolations(container);
      unmount();
    }
  });
});

describe("the locked Aguardando post-it (PRD 0010 req. 9–10, 19–20, D247)", () => {
  const locked = note({
    id: "n9",
    category: "AWAITING_REPLY",
    title: "Proposta revisada para a Northwind",
    summary: "O Tomás ainda não respondeu sobre a proposta.",
    messageCount: 1,
    awaiting: {
      state: "WAITING",
      outcome: "OPEN",
      sentAt: "2026-12-08T13:00:00.000Z",
      lastNudgeAt: null,
      dueAt: "2026-12-11T13:00:00.000Z",
      bouncedAt: null,
      autoReplyAt: null,
      waitFor: "a proposta revisada",
      recipient: { name: "Tomás Ibarra", email: "tomas@northwind.example", company: null },
      nudgesInThread: 0,
      nudgesOffChannel: 0,
      gmailUrl: "https://mail.google.com/mail/#all/abc",
    },
  });
  const contact: Contact = {
    upgradeUrl: "https://pinbox.app/assinar",
    supportEmail: "ajuda@pinbox.app",
  };
  const showLocked = (c = contact) =>
    render(
      <Note
        note={locked}
        now={NOW}
        timeZone={TZ}
        tilt
        onNudge={() => {}}
        actions={<button type="button">✓</button>}
        nudgeLocked={c}
      />,
    );

  it("keeps the shell, hides the content and has no link or button but Assine agora", async () => {
    const { container } = showLocked();
    const card = screen.getByRole("article", { name: "Cobrança de resposta desativada" });
    expect(card).toHaveClass("border-dashed", "border-2", "bg-white", "overflow-hidden");
    // The blurred copy: hidden from screen readers, nothing focusable in it.
    const blurred = card.querySelector('[aria-hidden="true"].blur-\\[6px\\]');
    expect(blurred).not.toBeNull();
    expect(blurred).toHaveTextContent("Proposta revisada para a Northwind");
    expect(blurred!.querySelectorAll("a, button, [tabindex]")).toHaveLength(0);
    expect(within(card).queryByText("Proposta revisada para a Northwind")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: /Proposta/ })).toBeNull();
    // Only the overlay's link: no "Cobrar", no ✓, no 👎, no link to the conversation.
    expect(within(card).getAllByRole("link")).toHaveLength(1);
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
    const overlay = within(card).getByRole("note", { name: "Cobrança de resposta desativada" });
    expect(within(overlay).getByRole("link", { name: "Assine agora" })).toHaveAttribute(
      "href",
      "https://pinbox.app/assinar",
    );
    await expectNoAxeViolations(container);
  });

  it("goes to an e-mail to support without the upgrade page, and hides without both (D236)", () => {
    const { unmount } = showLocked({ upgradeUrl: null, supportEmail: "ajuda@pinbox.app" });
    expect(screen.getByRole("link", { name: "Assine agora" })).toHaveAttribute(
      "href",
      "mailto:ajuda@pinbox.app?subject=Quero%20assinar%20o%20Pinbox",
    );
    unmount();
    showLocked({ upgradeUrl: null, supportEmail: null });
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("note", { name: "Cobrança de resposta desativada" })).toBeVisible();
  });

  it("records the click with a beacon, nothing else (D243)", () => {
    const sendBeacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true });
    showLocked();
    const link = screen.getByRole("link", { name: "Assine agora" });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [path, body] = sendBeacon.mock.calls[0] as unknown as [string, Blob];
    expect(path).toBe("/api/funnel");
    expect(body.type).toBe("application/json");
  });

  it("leaves other post-its alone", () => {
    render(
      <Note
        note={note({ title: "Contrato" })}
        now={NOW}
        timeZone={TZ}
        tilt={false}
        nudgeLocked={contact}
      />,
    );
    expect(screen.getByRole("link", { name: "Contrato" })).toBeInTheDocument();
  });
});
