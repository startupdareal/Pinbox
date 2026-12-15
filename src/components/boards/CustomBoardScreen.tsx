import type { ReactNode } from "react";
import type { Contact } from "@/lib/features";
import type { BoardNote } from "@/lib/board";
import { Note } from "../board/Note";
import { Tag } from "../ui/Tag";

export const customBoardCopy = {
  tag: "Quadro personalizado",
  goal: "Objetivo:",
  found: (n: number) => (n === 1 ? "1 e-mail" : `${n} e-mails`),
  foundBefore: "O Pinbox encontrou",
  foundAfter: "ligados a esse objetivo e vai fixar aqui os novos que chegarem.",
  emptyTitle: "Nenhum e-mail ligado a esse objetivo por enquanto",
  emptyText:
    "Quando chegar um e-mail sobre isso, o Pinbox fixa o post-it aqui automaticamente. Você também pode reescrever o objetivo.",
  notesHeading: "Notas",
} as const;

export type CustomBoardScreenProps = {
  name: string;
  goal: string;
  notes: BoardNote[];
  timeZone: string;
  tilt: boolean;
  /** ISO time the page was made. */
  now: string;
  /** The header's buttons: "Editar objetivo" and the "⋯" menu (9.5). */
  actions?: ReactNode;
  /** "Cobrança de resposta" is off: pinned Aguardando post-its render locked (PRD 0010). */
  nudgeLocked?: Contact;
};

/**
 * A built custom board (PRD req. 44, 48; task 9.3), as on the design: the "Quadro
 * personalizado" tag, the name, the goal, how many emails were found, and the pinned notes
 * in the main board's layout. With none, it says new matches will appear on their own.
 */
export function CustomBoardScreen({
  name,
  goal,
  notes,
  timeZone,
  tilt,
  now,
  actions,
  nudgeLocked,
}: CustomBoardScreenProps) {
  const at = new Date(now);
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-2">
          <Tag tone="lime" className="self-start">
            {customBoardCopy.tag}
          </Tag>
          <h1 className="text-heading-h4 break-words">{name}</h1>
          <p className="text-body-m break-words">
            <strong>{customBoardCopy.goal}</strong> {goal}
          </p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>

      {notes.length > 0 ? (
        <>
          <p className="rounded-m bg-black px-6 py-4 text-body-m text-white">
            {customBoardCopy.foundBefore}{" "}
            <strong className="text-primary">{customBoardCopy.found(notes.length)}</strong>{" "}
            {customBoardCopy.foundAfter}
          </p>
          {/* The notes are h3, as on the main board: this keeps the outline in order. */}
          <h2 className="sr-only">{customBoardCopy.notesHeading}</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-6 gap-y-8 p-1">
            {notes.map((note) => (
              <li key={note.id} className="flex flex-col *:grow">
                <Note
                  note={note}
                  now={at}
                  timeZone={timeZone}
                  tilt={tilt}
                  nudgeLocked={nudgeLocked}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <section className="flex max-w-[800px] flex-col gap-2 rounded-m bg-tertiary p-6 sm:p-8">
          <h2 className="text-heading-h6">{customBoardCopy.emptyTitle}</h2>
          <p className="text-body-m">{customBoardCopy.emptyText}</p>
        </section>
      )}
    </div>
  );
}
