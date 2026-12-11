"use client";

import { pageTitle } from "@/lib/copy";
import { useId, useState, useTransition } from "react";
import { exampleGoals, GOAL_MAX, goalError } from "@/lib/custom-boards";
import { Button } from "../ui/Button";

export const newBoardCopy = {
  title: pageTitle.newBoard,
  question: "O que estamos organizando aqui?",
  help: "Escreva com suas palavras o que você quer resolver. O Pinbox procura no seu Gmail os e-mails ligados a esse objetivo e fixa os post-its neste quadro.",
  placeholder:
    "Ex.: Quero acompanhar tudo da mudança de apartamento em janeiro: contrato, transportadora e vistoria.",
  ideas: "Ideias para começar",
  build: "Montar quadro",
  building: "Montando…",
  readOnly: "O Pinbox só organiza. Nada muda no seu Gmail.",
  failed: "Não foi possível montar o quadro. Tente de novo.",
} as const;

export type NewBoardScreenProps = {
  /** The server action: redirects to the new board, or returns why it can't. */
  onBuild: (goal: string) => Promise<{ error: string } | void>;
};

/**
 * The "Novo quadro" empty state (PRD req. 42; task 9.1), as on the design: the question,
 * the goal box with a counter, three example goals that fill it, and "Montar quadro",
 * disabled while the box is empty.
 */
export function NewBoardScreen({ onBuild }: NewBoardScreenProps) {
  const [goal, setGoal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ids = { heading: useId(), help: useId(), error: useId(), count: useId() };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = goalError(goal);
    if (problem) {
      setError(problem);
      return;
    }
    startTransition(async () => {
      try {
        const result = await onBuild(goal);
        if (result?.error) setError(result.error);
      } catch (thrown) {
        // redirect() ends the action by throwing; let Next.js handle it.
        if (isRedirect(thrown)) throw thrown;
        setError(newBoardCopy.failed);
      }
    });
  }

  return (
    <section
      aria-labelledby={ids.heading}
      className="mx-auto mt-10 flex w-full max-w-[800px] flex-col gap-6 rounded-m bg-tertiary p-6 sm:p-12"
    >
      <NewBoardArt />
      <div className="flex flex-col gap-2">
        <h1 id={ids.heading} className="text-heading-h4 sm:text-heading-h3">
          {newBoardCopy.question}
        </h1>
        <p id={ids.help} className="text-body-l">
          {newBoardCopy.help}
        </p>
      </div>
      <form onSubmit={submit} method="post" className="flex flex-col gap-6" noValidate>
        <div className="flex flex-col gap-2">
          <textarea
            aria-labelledby={ids.heading}
            aria-describedby={[ids.help, ids.count, error ? ids.error : null]
              .filter(Boolean)
              .join(" ")}
            aria-invalid={error ? true : undefined}
            rows={4}
            maxLength={GOAL_MAX}
            value={goal}
            placeholder={newBoardCopy.placeholder}
            onChange={(event) => {
              setGoal(event.target.value);
              if (error) setError(null);
            }}
            className="min-h-36 w-full resize-y rounded-m bg-gray-400 p-4 text-body-m placeholder:text-black/70 focus:bg-white focus:shadow-[inset_0_0_0_1px_var(--color-gray-800)] focus:outline-none aria-invalid:outline-2 aria-invalid:outline-error"
          />
          <div className="flex items-start gap-4 text-body-s">
            {error && (
              <p id={ids.error} role="alert" className="font-bold">
                {error}
              </p>
            )}
            <span id={ids.count} className="ml-auto tabular-nums">
              <span aria-hidden="true">
                {goal.length}/{GOAL_MAX}
              </span>
              <span className="sr-only">Até {GOAL_MAX} caracteres.</span>
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-body-s font-bold">{newBoardCopy.ideas}</span>
          <div className="flex flex-wrap gap-2">
            {exampleGoals.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setGoal(example);
                  setError(null);
                }}
                className="min-h-11 rounded-full border border-gray-700 bg-white px-4 py-2 text-left text-body-s transition-colors duration-200 hover:bg-gray-300"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button
            type="submit"
            disabled={goal.trim().length === 0 || pending}
            className="h-14 px-8"
          >
            {pending ? newBoardCopy.building : newBoardCopy.build}
          </Button>
          <span className="text-body-s">{newBoardCopy.readOnly}</span>
        </div>
      </form>
    </section>
  );
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

/** The design's lime note with a plus. */
function NewBoardArt() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M8 8h48v32L40 56H8z"
        className="fill-primary"
        stroke="#000"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M40 56V40h16" fill="none" stroke="#000" strokeWidth="2" strokeLinejoin="round" />
      <path d="M24 24v16M16 32h16" stroke="#000" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
