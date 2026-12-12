import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GoogleSignInButton, type GoogleButtonVariant } from "./GoogleSignInButton";
import { LoginCta, RETRY_LABEL } from "./LoginCta";

// The Google buttons' labels and looks (PRD 0003 req. 22, D63). Every one submits the
// sign-in form it sits in: the page gives each the existing signInWithGoogle action.

const G_FILLS = ["#EA4335", "#4285F4", "#FBBC05", "#34A853"];

function gFills(button: HTMLElement) {
  return [...button.querySelectorAll("path[fill]")].map((p) => p.getAttribute("fill"));
}

describe("GoogleSignInButton variants", () => {
  it.each<GoogleButtonVariant>(["login", "hero", "light"])(
    "%s shows Google's full-color G, hidden from screen readers",
    (variant) => {
      render(<GoogleSignInButton variant={variant}>Continuar com o Google</GoogleSignInButton>);
      const button = screen.getByRole("button", { name: "Continuar com o Google" });
      expect(button).toHaveAttribute("type", "submit");
      expect(gFills(button)).toEqual(G_FILLS);
      expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    },
  );

  it("header is the small black button without a G (D63)", () => {
    render(<GoogleSignInButton variant="header">Entrar com o Google</GoogleSignInButton>);
    const button = screen.getByRole("button", { name: "Entrar com o Google" });
    expect(button).toHaveAttribute("type", "submit");
    expect(button.querySelector("svg")).toBeNull();
    expect(button).toHaveClass("h-11", "rounded-m", "bg-black", "text-white", "text-button-l");
  });

  it("hero is black and light is white, both 64 px", () => {
    render(
      <>
        <GoogleSignInButton variant="hero">Hero</GoogleSignInButton>
        <GoogleSignInButton variant="light">Light</GoogleSignInButton>
      </>,
    );
    expect(screen.getByRole("button", { name: "Hero" })).toHaveClass("h-16", "bg-black");
    expect(screen.getByRole("button", { name: "Light" })).toHaveClass("h-16", "bg-white");
  });

  it("keeps the arrow only on the sign-in card's button", () => {
    render(
      <>
        <GoogleSignInButton>Login</GoogleSignInButton>
        <GoogleSignInButton variant="hero">Hero</GoogleSignInButton>
      </>,
    );
    // The login button holds the G and the arrow; the hero button only the G.
    expect(screen.getByRole("button", { name: "Login" }).querySelectorAll("svg")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Hero" }).querySelectorAll("svg")).toHaveLength(1);
  });

  it("adds a caller's class, e.g. a width", () => {
    render(<GoogleSignInButton variant="hero" className="w-full" />);
    expect(screen.getByRole("button")).toHaveClass("w-full", "h-16");
  });
});

describe("LoginCta labels", () => {
  it.each([
    ["Continuar com o Google", "hero"],
    ["Continuar com o Google", "light"],
    ["Entrar com o Google", "header"],
  ] as const)("shows %s on the %s button and submits the form", async (label, variant) => {
    const action = vi.fn();
    render(<LoginCta action={action} problem={null} label={label} variant={variant} />);
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(action).toHaveBeenCalledOnce();
  });

  it("keeps today's label by default", () => {
    render(<LoginCta action={vi.fn()} problem={null} />);
    expect(screen.getByRole("button", { name: "Entrar com Google" })).toBeInTheDocument();
  });

  it.each(["gmail-declined", "failed"] as const)(
    "says %s → Tentar de novo, whatever label the page passes",
    (problem) => {
      render(
        <LoginCta
          action={vi.fn()}
          problem={problem}
          label="Continuar com o Google"
          variant="hero"
        />,
      );
      expect(RETRY_LABEL).toBe("Tentar de novo");
      expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Continuar com o Google" })).toBeNull();
    },
  );

  it("shows Abrindo o Google… and disables the button while the form submits", async () => {
    // An action that never settles keeps the form pending.
    const action = vi.fn(() => new Promise<void>(() => {}));
    render(
      <LoginCta action={action} problem={null} label="Continuar com o Google" variant="hero" />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Continuar com o Google" }));

    const pending = await screen.findByRole("button", { name: "Abrindo o Google…" });
    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute("aria-busy", "true");
    expect(pending).toHaveClass("h-16"); // keeps its look while pending
    expect(action).toHaveBeenCalledOnce();
  });
});
