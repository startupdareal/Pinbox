import Link from "next/link";
import type { BoardNotice as Notice } from "@/lib/board-state";
import { llmErrorMessage, llmStatusLabel, plural } from "@/lib/copy";
import { routes } from "@/lib/routes";
import { NoteIcon } from "../icons";
import { buttonClasses } from "../ui/Button";
import { Tag } from "../ui/Tag";

// The board's empty and error states (task 6.5): the first import, no AI (D2), an AI in
// "Erro" (D8), notes still being read, and an empty board.

export const noticeCopy = {
  importingTitle: "Importando seus e-mails",
  importingText:
    "O Pinbox está lendo os últimos 30 dias da sua caixa. Os post-its aparecem aqui aos poucos; você não precisa recarregar a página.",
  noLlmTitle: "Conecte uma IA para ver seus post-its",
  noLlmText:
    "O Pinbox usa um modelo de linguagem para ler seus e-mails e escrever os resumos. Escolha o provedor em Configurações.",
  connect: "Conectar uma IA",
  errorTitle: "A conexão com a IA parou de funcionar",
  errorFallback: "Algo deu errado ao falar com o provedor. Confira a conexão.",
  openSettings: "Abrir Configurações",
  waiting: (n: number) =>
    n === 1
      ? "1 conversa está esperando para virar post-it."
      : `${n} conversas estão esperando para virar post-it.`,
  analyzingTitle: "Lendo suas conversas",
  analyzing: (n: number) =>
    `Lendo ${plural(n, "conversa", "conversas")}. As notas aparecem aqui aos poucos.`,
  emptyTitle: "Nada no seu quadro agora",
  emptyText:
    "Quando chegar um e-mail que precisa de você, ele aparece aqui como post-it. Newsletters, recibos e notificações ficam em Ignorados.",
} as const;

/** A large card in place of the notes: import, no AI, empty board. */
function EmptyCard({
  title,
  children,
  live,
}: {
  title: string;
  children: React.ReactNode;
  live?: boolean;
}) {
  return (
    <section
      aria-labelledby="board-notice-title"
      className="flex flex-col items-start gap-4 rounded-m bg-gray-300 p-8"
    >
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-m bg-primary"
      >
        <NoteIcon size={24} className={live ? "motion-safe:animate-pulse" : undefined} />
      </span>
      <h2 id="board-notice-title" className="text-content-l">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** `alone`: there are no notes yet, so the notice takes their place as a card. */
export function BoardNotice({ notice, alone = false }: { notice: Notice; alone?: boolean }) {
  switch (notice.kind) {
    case "importing":
      return (
        <EmptyCard title={noticeCopy.importingTitle} live>
          <p className="max-w-[640px] text-body-m">{noticeCopy.importingText}</p>
        </EmptyCard>
      );
    case "no-llm":
      return (
        <EmptyCard title={noticeCopy.noLlmTitle}>
          <p className="max-w-[640px] text-body-m">{noticeCopy.noLlmText}</p>
          {notice.waiting > 0 && (
            <p className="text-body-m font-bold">{noticeCopy.waiting(notice.waiting)}</p>
          )}
          <Link href={routes.settingsLlm} className={buttonClasses()}>
            {noticeCopy.connect}
          </Link>
        </EmptyCard>
      );
    case "llm-error":
      return (
        <section
          role="alert"
          aria-labelledby="board-notice-title"
          className="flex flex-wrap items-center justify-between gap-4 rounded-m bg-tertiary p-6"
        >
          <div className="flex min-w-0 flex-[1_1_420px] flex-col items-start gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <Tag tone="error">{llmStatusLabel.ERROR}</Tag>
              <h2 id="board-notice-title" className="text-content-s">
                {noticeCopy.errorTitle}
              </h2>
            </div>
            <p className="text-body-s">
              {notice.error ? llmErrorMessage[notice.error] : noticeCopy.errorFallback}
            </p>
            {notice.waiting > 0 && (
              <p className="text-body-s font-bold">{noticeCopy.waiting(notice.waiting)}</p>
            )}
          </div>
          <Link href={routes.settingsLlm} className={buttonClasses()}>
            {noticeCopy.openSettings}
          </Link>
        </section>
      );
    case "analyzing":
      if (alone) {
        return (
          <EmptyCard title={noticeCopy.analyzingTitle} live>
            <p className="max-w-[640px] text-body-m">{noticeCopy.analyzing(notice.waiting)}</p>
          </EmptyCard>
        );
      }
      return (
        <p className="flex items-center gap-2 text-body-s font-medium">
          <span
            aria-hidden="true"
            className="size-2 flex-none rounded-full bg-cta motion-safe:animate-pulse"
          />
          {noticeCopy.analyzing(notice.waiting)}
        </p>
      );
  }
}

export function EmptyBoard() {
  return (
    <EmptyCard title={noticeCopy.emptyTitle}>
      <p className="max-w-[640px] text-body-m">{noticeCopy.emptyText}</p>
    </EmptyCard>
  );
}
