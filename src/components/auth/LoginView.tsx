import type { ReactNode } from "react";
import { LogoMark } from "../icons";
import { Tag } from "../ui/Tag";
import { LoginCta, type SignInAction } from "./LoginCta";

// The "Login — Entrar com Google" screen (PRD §4.1). Copy follows the design canvas.

/** What Pinbox can do with Gmail, shown before sign-in (PRD req. 6). */
export const CAN = [
  "Ler e-mails para resumi-los",
  "Ver remetentes e destinatários para montar os contatos",
] as const;

/** What it never does (PRD req. 6): send, reply, forward, delete, archive, move, label, mark read. */
export const NEVER = [
  "Envia, responde ou encaminha",
  "Exclui, arquiva ou move",
  "Adiciona etiquetas ou marca como lido",
] as const;

function CheckBullet() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 flex-none">
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="var(--color-primary)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M7.5 12.5l3 3 6-6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CrossBullet() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 flex-none">
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="var(--color-gray-400)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M8.5 8.5l7 7M15.5 8.5l-7 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

const featureIcons = {
  mail: (
    <>
      <rect
        x="5"
        y="7"
        width="38"
        height="30"
        rx="3"
        fill="var(--color-primary)"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M5 11l19 13 19-13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M14 43h20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  note: (
    <>
      <path
        d="M7 7h34v24l-10 10H7z"
        fill="var(--color-primary)"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M31 41V31h10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M14 16h20M14 23h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  people: (
    <>
      <circle
        cx="18"
        cy="17"
        r="8"
        fill="var(--color-primary)"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M4 41c0-8 6-12 14-12s14 4 14 12"
        fill="var(--color-primary)"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M32 9a8 8 0 0 1 0 16M36 29c5 2 8 6 8 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
};

const features: { icon: keyof typeof featureIcons; title: string; text: string }[] = [
  {
    icon: "mail",
    title: "Lê, mas nunca age",
    text: "Acesso somente leitura. Nada é enviado, movido, etiquetado ou marcado como lido.",
  },
  {
    icon: "note",
    title: "Só o que importa vira nota",
    text: "Perguntas esperando por você, tarefas, prazos e novidades de verdade. Newsletters e recibos ficam de fora.",
  },
  {
    icon: "people",
    title: "Contatos que se organizam sozinhos",
    text: "Veja com quem você fala, quando teve notícias de cada pessoa e o que ainda está em aberto.",
  },
];

const steps: { title: string; text: string }[] = [
  { title: "Entre com Google", text: "Escolha a conta do Gmail." },
  { title: "Aprove a leitura", text: "Uma única tela do Google." },
  { title: "Veja seu quadro", text: "Os primeiros post-its em minutos." },
];

export type LoginViewProps = {
  /** Form action that starts Google sign-in (a server action in the page). */
  action: SignInAction;
  /**
   * Replaces the default sign-in form, e.g. the page's form with a notice read from the
   * URL inside <Suspense>. Default: the plain form.
   */
  cta?: ReactNode;
};

export function LoginView({ action, cta }: LoginViewProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-[1368px] items-center justify-between gap-4 px-6 py-8 nav:px-10">
        <div className="flex items-center gap-2">
          <LogoMark />
          <span className="font-display text-heading-h6">Pinbox</span>
        </div>
        <Tag tone="gray" className="text-body-s font-medium">
          Leva menos de 1 minuto
        </Tag>
      </header>

      <main className="mx-auto flex w-full max-w-[1368px] flex-wrap items-center gap-20 px-6 pt-4 pb-20 nav:px-10 nav:pt-10">
        <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-10">
          <div className="flex flex-col gap-4">
            <h1 className="text-heading-h4 nav:text-heading-h2">
              Sua caixa de entrada, resumida em post-its
            </h1>
            <p className="text-subtitle-s">
              O Pinbox lê seu Gmail, entende o que importa e fixa no seu quadro como um resumo
              curto. O resto fica fora do seu caminho.
            </p>
          </div>

          <ul className="flex flex-col gap-6">
            {features.map((feature) => (
              <li key={feature.title} className="flex items-start gap-4">
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                  className="flex-none"
                >
                  {featureIcons[feature.icon]}
                </svg>
                <div className="flex flex-col gap-1">
                  <span className="font-display text-content-s">{feature.title}</span>
                  <span className="text-body-m">{feature.text}</span>
                </div>
              </li>
            ))}
          </ul>

          <section
            aria-labelledby="cta-h"
            className="flex flex-col gap-4 rounded-m bg-primary p-6 shadow-card nav:p-8"
          >
            <h2 id="cta-h" className="text-heading-h6">
              Comece com um clique
            </h2>
            {cta ?? <LoginCta action={action} problem={null} />}
            <p className="text-body-s">
              Sem cadastro e sem senha nova. Ao entrar, o Pinbox já identifica sua caixa do Gmail e
              começa a montar seu quadro. Desconecte quando quiser em Configurações.
            </p>
          </section>

          <ol aria-label="Como funciona" className="flex flex-wrap gap-4">
            {steps.map((step, index) => (
              <li key={step.title} className="flex flex-[1_1_160px] items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-8 flex-none items-center justify-center rounded-full bg-primary text-body-s font-bold"
                >
                  {index + 1}
                </span>
                <span className="text-body-s">
                  <strong>{step.title}</strong>
                  <br />
                  {step.text}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-8">
          {/* Two sample notes: decoration only. */}
          <div aria-hidden="true" className="relative h-64">
            <div className="absolute top-8 left-[4%] flex w-[54%] -rotate-4 flex-col gap-2 rounded-m bg-note-deadline p-6 shadow-card motion-reduce:rotate-0">
              <Tag tone="orange" className="self-start">
                Prazo 14/12
              </Tag>
              <span className="font-display text-content-s">
                Contador precisa dos documentos do 4º tri
              </span>
            </div>
            <div className="absolute top-0 right-[4%] flex w-[54%] rotate-3 flex-col gap-2 rounded-m bg-note-reply p-6 shadow-card motion-reduce:rotate-0">
              <Tag tone="black" className="self-start">
                Precisa responder
              </Tag>
              <span className="font-display text-content-s">
                A Northwind quer um sim para a renovação
              </span>
              <span className="text-body-s">
                Confirme o upgrade até 12/12 para manter o preço deste ano.
              </span>
            </div>
          </div>

          <section
            aria-labelledby="perm-h"
            className="flex flex-col gap-6 rounded-m bg-white p-6 shadow-dialog nav:p-8"
          >
            <h2 id="perm-h" className="text-content-l">
              O que o Pinbox pode fazer com seu Gmail
            </h2>
            <div className="flex flex-wrap gap-6">
              <div className="flex flex-[1_1_200px] flex-col gap-2">
                <h3 className="font-sans text-body-s font-bold">Ele pode</h3>
                <ul className="flex flex-col gap-2 text-body-s">
                  {CAN.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckBullet />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-[1_1_200px] flex-col gap-2">
                <h3 className="font-sans text-body-s font-bold">Ele nunca</h3>
                <ul className="flex flex-col gap-2 text-body-s">
                  {NEVER.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CrossBullet />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="border-t border-gray-600 pt-4 text-body-xss">
              Login via Google (OAuth). Permissão pedida: somente leitura do Gmail (
              <code>gmail.readonly</code>). Nunca vemos sua senha.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
