import Link from "next/link";
import { cx } from "@/lib/cx";
import { initials } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { ConversationData } from "@/server/queries/conversation";
import { ExternalLinkIcon } from "../icons";

// The conversation page's side column (PRD req. 34; task 7.3), as in the design:
// "Pessoas nesta conversa", "Por que está no seu quadro" and the Gmail link.

export const asideCopy = {
  people: "Pessoas nesta conversa",
  you: "Você",
  allContacts: "Ver todos os contatos",
  whyOnBoard: "Por que está no seu quadro",
  whySkipped: "Por que ficou fora do quadro",
  openInGmail: "Ver os e-mails originais no Gmail",
  newTab: "(abre em uma nova aba)",
  readOnly:
    "Abre o Gmail em uma nova aba. O Pinbox só lê seus e-mails; nunca responde, move nem marca nada.",
} as const;

/** "1 resposta nesta conversa", "Nenhuma resposta sua nesta conversa". */
export function userRepliesLine(count: number): string {
  if (count === 0) return "Nenhuma resposta sua nesta conversa";
  return count === 1 ? "1 resposta nesta conversa" : `${count} respostas nesta conversa`;
}

function PersonRow({
  initials: label,
  name,
  detail,
  you = false,
}: {
  initials: string;
  name: string;
  detail: string;
  you?: boolean;
}) {
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={cx(
          "flex size-10 flex-none items-center justify-center rounded-full text-body-xss font-bold",
          you ? "bg-primary" : "bg-gray-500",
        )}
      >
        {label}
      </span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-body-s font-bold">{name}</span>
        <span className="truncate text-body-s">{detail}</span>
      </div>
    </li>
  );
}

export function ConversationAside({
  conversation: c,
}: {
  conversation: Pick<
    ConversationData,
    "people" | "userReplies" | "whyFlagged" | "gmailUrl" | "category"
  >;
}) {
  return (
    <>
      <section
        aria-labelledby="people-heading"
        className="flex flex-col gap-4 rounded-m bg-white p-6 shadow-card"
      >
        <h2 id="people-heading" className="font-display text-content-s">
          {asideCopy.people}
        </h2>
        <ul className="flex flex-col gap-4">
          {c.people.map((person) => (
            <PersonRow
              key={person.email}
              initials={initials(person.name, person.email)}
              name={person.name ?? person.email}
              // The company when known; otherwise the address, so two people never look alike.
              detail={person.company ?? (person.name ? person.email : "")}
            />
          ))}
          <PersonRow
            initials="VC"
            name={asideCopy.you}
            detail={userRepliesLine(c.userReplies)}
            you
          />
        </ul>
        <Link
          href={routes.contacts}
          className="inline-flex min-h-11 items-center self-start text-body-s font-bold"
        >
          {asideCopy.allContacts}
        </Link>
      </section>

      {c.whyFlagged.length > 0 && (
        <section
          aria-labelledby="why-heading"
          className="flex flex-col gap-4 rounded-m bg-tertiary p-6"
        >
          <h2 id="why-heading" className="font-display text-content-s">
            {c.category === "SKIPPED" ? asideCopy.whySkipped : asideCopy.whyOnBoard}
          </h2>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-body-s">
            {c.whyFlagged.map((reason, i) => (
              <li key={i}>{reason}</li>
            ))}
          </ul>
        </section>
      )}

      <section
        aria-label="E-mails originais"
        className="flex flex-col gap-2 rounded-m bg-gray-400 p-6"
      >
        <a
          href={c.gmailUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 self-start text-body-s font-bold"
        >
          {asideCopy.openInGmail}
          <ExternalLinkIcon size={16} /> <span className="sr-only">{asideCopy.newTab}</span>
        </a>
        <p className="text-body-xss">{asideCopy.readOnly}</p>
      </section>
    </>
  );
}
