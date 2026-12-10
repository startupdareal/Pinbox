"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { GOAL_MAX, goalError, NAME_MAX, nameError } from "@/lib/custom-boards";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Menu } from "../ui/Menu";
import { TextArea } from "../ui/TextArea";
import { TextField } from "../ui/TextField";

type Result = { ok: true } | { ok: false; error: string } | { ok: false; reason: "not_found" };

export type BoardActionHandlers = {
  editGoal: (boardId: string, goal: string) => Promise<Result>;
  rename: (boardId: string, name: string) => Promise<Result>;
  /** Redirects to the main board when it works. */
  remove: (boardId: string) => Promise<Result | void>;
};

export const boardActionsCopy = {
  editGoal: "Editar objetivo",
  more: "Mais ações do quadro",
  rename: "Renomear",
  delete: "Excluir quadro",
  cancel: "Cancelar",
  goalTitle: "Editar objetivo",
  goalLabel: "Objetivo",
  goalText:
    "O Pinbox vai procurar de novo os e-mails ligados ao novo objetivo e tirar do quadro os que não combinam mais.",
  saveGoal: "Salvar e remontar",
  renameTitle: "Renomear quadro",
  nameLabel: "Nome do quadro",
  saveName: "Salvar nome",
  deleteTitle: (name: string) => `Excluir o quadro “${name}”?`,
  deleteText:
    "Os post-its continuam no seu quadro principal, e nada muda no seu Gmail. Não dá para desfazer.",
  confirmDelete: "Excluir quadro",
  saving: "Salvando…",
  failed: "Não foi possível salvar. Tente de novo.",
  gone: "Este quadro não existe mais.",
} as const;

type Open = "goal" | "rename" | "delete" | null;

function messageFor(result: Result | void): string | null {
  if (!result || result.ok) return null;
  return "error" in result ? result.error : boardActionsCopy.gone;
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

/**
 * The custom board's header (PRD req. 44, 46, 49; D5; task 9.5): "Editar objetivo" and a
 * "⋯" menu with "Renomear" and "Excluir quadro", each in a dialog.
 */
export function BoardActions({
  boardId,
  name,
  goal,
  actions,
}: {
  boardId: string;
  name: string;
  goal: string;
  actions: BoardActionHandlers;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [goalDraft, setGoalDraft] = useState(goal);
  const [nameDraft, setNameDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formIds = { goal: useId(), rename: useId() };

  function show(which: Open) {
    setError(null);
    setGoalDraft(goal);
    setNameDraft(name);
    setOpen(which);
  }

  function run(call: () => Promise<Result | void>, after: () => void) {
    startTransition(async () => {
      try {
        const message = messageFor(await call());
        if (message) {
          setError(message);
          return;
        }
        setOpen(null);
        after();
      } catch (thrown) {
        if (isRedirect(thrown)) throw thrown; // "Excluir quadro" goes to the main board.
        setError(boardActionsCopy.failed);
      }
    });
  }

  const cancel = (
    <Button variant="secondary" onClick={() => setOpen(null)}>
      {boardActionsCopy.cancel}
    </Button>
  );

  return (
    <>
      <Button variant="secondary" onClick={() => show("goal")} className="h-12">
        {boardActionsCopy.editGoal}
      </Button>
      <Menu
        label={boardActionsCopy.more}
        align="end"
        triggerVariant="gray"
        items={[
          { label: boardActionsCopy.rename, onSelect: () => show("rename") },
          { label: boardActionsCopy.delete, onSelect: () => show("delete") },
        ]}
      />

      <Dialog
        open={open === "goal"}
        onClose={() => setOpen(null)}
        title={boardActionsCopy.goalTitle}
        description={boardActionsCopy.goalText}
        footer={
          <>
            {cancel}
            <Button type="submit" form={formIds.goal} disabled={pending}>
              {pending ? boardActionsCopy.saving : boardActionsCopy.saveGoal}
            </Button>
          </>
        }
      >
        <form
          id={formIds.goal}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const problem = goalError(goalDraft);
            if (problem) return setError(problem);
            // The page shows "Montando seu quadro…" until the build is done.
            run(
              () => actions.editGoal(boardId, goalDraft),
              () => router.refresh(),
            );
          }}
        >
          <TextArea
            label={boardActionsCopy.goalLabel}
            value={goalDraft}
            maxLength={GOAL_MAX}
            showCount
            rows={5}
            error={open === "goal" ? error : null}
            onChange={(event) => {
              setGoalDraft(event.target.value);
              setError(null);
            }}
          />
        </form>
      </Dialog>

      <Dialog
        open={open === "rename"}
        onClose={() => setOpen(null)}
        title={boardActionsCopy.renameTitle}
        footer={
          <>
            {cancel}
            <Button type="submit" form={formIds.rename} disabled={pending}>
              {pending ? boardActionsCopy.saving : boardActionsCopy.saveName}
            </Button>
          </>
        }
      >
        <form
          id={formIds.rename}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const problem = nameError(nameDraft);
            if (problem) return setError(problem);
            // The sidebar shows the new name too.
            run(
              () => actions.rename(boardId, nameDraft),
              () => router.refresh(),
            );
          }}
        >
          <TextField
            label={boardActionsCopy.nameLabel}
            value={nameDraft}
            maxLength={NAME_MAX}
            error={open === "rename" ? error : null}
            onChange={(event) => {
              setNameDraft(event.target.value);
              setError(null);
            }}
          />
        </form>
      </Dialog>

      <Dialog
        open={open === "delete"}
        onClose={() => setOpen(null)}
        title={boardActionsCopy.deleteTitle(name)}
        description={boardActionsCopy.deleteText}
        footer={
          <>
            {cancel}
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () => actions.remove(boardId),
                  () => router.refresh(),
                )
              }
            >
              {pending ? boardActionsCopy.saving : boardActionsCopy.confirmDelete}
            </Button>
          </>
        }
      >
        {open === "delete" && error && (
          <p role="alert" className="text-body-s font-bold">
            {error}
          </p>
        )}
      </Dialog>
    </>
  );
}
