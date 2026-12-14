import Link from "next/link";
import type { ReactNode } from "react";
import { routes } from "@/lib/routes";
import type { LoginProblem } from "@/lib/login-errors";
import { CalendarIcon, HourglassIcon, LogoMark, MagicWand, StatsIcon } from "../icons";
import { FeatureCard } from "./FeatureCard";
import { FunnelBeacon } from "./FunnelBeacon";
import { LandingVideo, PlayTriangle } from "./LandingVideo";
import { LandingVideoProvider } from "./LandingVideoProvider";
import { FEATURE_SEEKS, STEP_SEEKS } from "./landing-video";
import { LoginCta, type SignInAction } from "./LoginCta";
import { PendingGoogleButton } from "./PendingGoogleButton";
import { VideoSeekButton } from "./VideoSeekButton";

// The landing page at /entrar (PRD 0003, PRD 0009), built around the launch video. Copy
// follows the design's "Login — versão com vídeo" artboard. Server-rendered; only the video,
// its seek buttons and the sign-in buttons' pending state run in the browser.

/** What Pinbox can do with Gmail, shown before sign-in (PRD 0001 req. 6). */
export const CAN = [
  "Ler e-mails para resumi-los",
  "Ver remetentes e destinatários para montar os contatos",
  // PRD 0005 req. 40, written like the other two (D121): still gmail.readonly.
  "Ler os e-mails que você enviou para saber quem ainda não respondeu",
] as const;

/** What it never does (PRD 0001 req. 6): send, reply, forward, delete, archive, move, label, mark read. */
export const NEVER = [
  "Envia, responde ou encaminha",
  "Exclui, arquiva ou move",
  "Adiciona etiquetas ou marca como lido",
] as const;

const pains = [
  {
    quote: "Abro o Gmail e não sei por onde começar.",
    answer:
      "você começa pelo que importa: quem espera sua resposta, o que precisa de ação e o que tem prazo. O resto sai da frente.",
  },
  {
    quote: "Vi aquele e-mail importante tarde demais.",
    answer:
      "pedidos e prazos escondidos no meio da conversa viram um post-it, e as datas entram sozinhas na sua agenda.",
  },
  {
    quote: "Leio dez e-mails para entender um assunto.",
    answer:
      "a conversa inteira cabe em duas linhas, com o que você precisa fazer. Leia em segundos e siga o dia.",
  },
  {
    quote: "Mandei e esqueci de cobrar a resposta.",
    answer:
      "quem ainda não respondeu você aparece no quadro, com uma mensagem de cobrança pronta para copiar.",
  },
];

const steps = [
  {
    title: "Continue com o Google",
    text: "Um clique e o Pinbox já sabe qual é a sua caixa. Sem formulário, sem senha nova.",
  },
  {
    title: "A IA lê por você",
    text: "Ela separa o que pede resposta, ação ou tem prazo, resume cada conversa e monta sua agenda com as datas que encontrar.",
  },
  {
    title: "Você resolve e segue",
    text: "Bata o olho, marque como resolvido e veja na hora quantos minutos de leitura você deixou de gastar.",
  },
];

/** D60: no local model; D58: the first item's wording waits for the owner. */
const promises: [string, string][] = [
  [
    "Nada muda no seu Gmail sem a sua confirmação.",
    "Nada é apagado, arquivado ou marcado como lido.",
  ],
  ["Login pelo Google.", "A gente nunca vê nem guarda a sua senha."],
  ["Você escolhe a IA.", "Use o provedor que preferir."],
  ["Saiu, apagou.", "Desconecte quando quiser e os dados dos seus e-mails são apagados do Pinbox."],
];

export const HERO_LABEL = "Continuar com o Google";
export const HEADER_LABEL = "Entrar com o Google";

const sectionInner = "mx-auto w-full max-w-[1368px] px-4 py-20 nav:px-10";
/** Four cards: one column on phones, two from 640 px, four from 1280 px (D228). */
const cardGrid = "grid gap-6 sm:grid-cols-2 xl:grid-cols-4";
const h2Class = "font-display text-heading-h4 leading-[1.2] nav:text-heading-h3";

function CheckIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="flex-none"
    >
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

/** "Ele pode: a · b" as a list read item by item, shown on one line. */
function InlineList({
  title,
  items,
  label,
}: {
  title: string;
  items: readonly string[];
  label: string;
}) {
  return (
    <div>
      <strong>{title}</strong>{" "}
      <ul aria-label={label} className="inline">
        {items.map((item, index) => (
          <li key={item} className="inline">
            {index > 0 && <span aria-hidden="true"> · </span>}
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The hero's sign-in form, with the notices from the last attempt above it and
 * "Ver em 1 minuto" beside it (PRD 0003 req. 6–7, PRD 0009 req. 4).
 */
export function LandingHeroCta({
  action,
  problem,
  disconnected,
}: {
  action: SignInAction;
  problem: LoginProblem | null;
  disconnected?: boolean;
}) {
  return (
    <LoginCta
      action={action}
      problem={problem}
      disconnected={disconnected}
      label={HERO_LABEL}
      variant="hero"
      className="w-full nav:w-auto"
      aside={
        <VideoSeekButton
          at={0}
          className="inline-flex h-16 w-full items-center justify-center gap-3 rounded-m border-2 border-black bg-white pr-7 pl-4 text-body-l font-bold transition-colors duration-200 hover:bg-gray-300 nav:w-auto"
        >
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-full bg-primary"
          >
            <PlayTriangle size={14} />
          </span>
          Ver em 1 minuto
        </VideoSeekButton>
      }
    />
  );
}

export type LandingViewProps = {
  /** Form action that starts Google sign-in (a server action in the page). */
  action: SignInAction;
  /**
   * Replaces the hero's sign-in form, e.g. the page's form with a notice read from the
   * URL inside <Suspense>. Default: the plain form.
   */
  cta?: ReactNode;
};

export function LandingView({ action, cta }: LandingViewProps) {
  return (
    // The design's focus ring: purple, 3 px, 3 px away (PRD 0003 §6).
    <div className="flex min-h-screen flex-col overflow-x-clip [--focus-ring:var(--color-cta)] [&_:focus-visible]:outline-3 [&_:focus-visible]:outline-offset-3">
      <FunnelBeacon event="LANDING_VIEW" />
      <header className="mx-auto flex w-full max-w-[1368px] items-center justify-between gap-4 px-4 py-6 nav:px-10 nav:py-8">
        <div className="flex items-center gap-2">
          <LogoMark />
          <span className="font-display text-heading-h6">Pinbox</span>
        </div>
        <form action={action}>
          <PendingGoogleButton variant="header" label={HEADER_LABEL} />
        </form>
      </header>

      <LandingVideoProvider>
        <main className="flex flex-col">
          <section
            aria-labelledby="hero-h"
            className="mx-auto flex w-full max-w-[1368px] flex-col items-center gap-8 px-4 pt-4 text-center nav:px-10 nav:pt-10"
          >
            <p className="inline-flex items-center gap-3 text-body-m font-bold">
              <span aria-hidden="true" className="h-6 w-1 rounded-[2px] bg-secondary" />
              Para quem vive no Gmail
            </p>
            <h1
              id="hero-h"
              className="max-w-[880px] font-display text-heading-h2 tracking-[-0.015em] text-balance nav:text-[76px] nav:leading-[1.08]"
            >
              Recupere o{" "}
              <span className="rounded-m bg-primary px-3 box-decoration-clone">controle</span>
              <br className="hidden nav:inline" /> da{" "}
              <span className="whitespace-nowrap">sua inbox.</span>
            </h1>
            <p className="max-w-[760px] text-body-l nav:text-[22px] nav:leading-[1.45]">
              Economize <strong className="border-b-4 border-secondary">até 90% do tempo</strong>{" "}
              que você passa nos e-mails. O Pinbox lê tudo e entrega só o que pede você, em post-its
              de duas linhas.
            </p>
            {cta ?? <LandingHeroCta action={action} problem={null} />}
            <p className="-mt-4 text-body-s">
              Sem cadastro e sem senha nova. Seu primeiro quadro fica pronto em minutos.
            </p>
          </section>

          <LandingVideo />

          <section aria-labelledby="pain-h" className="bg-gray-400">
            <div className={`${sectionInner} flex flex-col gap-10`}>
              <h2 id="pain-h" className={h2Class}>
                Soa familiar?
              </h2>
              <ul className={cardGrid}>
                {pains.map((pain) => (
                  <li key={pain.quote} className="flex flex-col gap-4 rounded-m bg-white p-8">
                    <p className="font-display text-content-l">“{pain.quote}”</p>
                    <p className="border-t border-gray-600 pt-4 text-body-m">
                      <strong>Com o Pinbox,</strong> {pain.answer}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section aria-labelledby="how-h">
            <div className={`${sectionInner} flex flex-col gap-10`}>
              <h2 id="how-h" className={h2Class}>
                Do caos ao quadro em três passos
              </h2>
              <ol className="grid gap-8 nav:grid-cols-3">
                {steps.map((step, index) => (
                  <li key={step.title} className="flex flex-col items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-12 items-center justify-center rounded-full bg-primary font-display text-subtitle-s font-bold"
                    >
                      {index + 1}
                    </span>
                    <h3 className="font-display text-content-l">{step.title}</h3>
                    <p className="text-body-m">{step.text}</p>
                    <VideoSeekButton
                      at={STEP_SEEKS[index].at}
                      className="inline-flex items-center gap-2 text-button-m underline decoration-secondary decoration-2 underline-offset-4"
                    >
                      <PlayTriangle size={12} />
                      Ver no vídeo · {STEP_SEEKS[index].time}
                    </VideoSeekButton>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section aria-labelledby="more-h" className="bg-gray-400">
            <div className={`${sectionInner} flex flex-col gap-10`}>
              <div className="flex flex-col gap-3">
                <h2 id="more-h" className={h2Class}>
                  E o quadro continua trabalhando por você
                </h2>
                <p className="text-body-l">
                  Depois do primeiro quadro, o Pinbox segue de olho na sua caixa.
                </p>
              </div>
              <ul className={cardGrid}>
                <FeatureCard
                  icon={<HourglassIcon size={26} />}
                  tileClassName="border-2 border-dashed border-black bg-white"
                  tag={{ text: "Novo", className: "bg-secondary" }}
                  title="Quem ainda não respondeu"
                  seek={FEATURE_SEEKS.awaiting}
                >
                  O Pinbox lê o que você enviou e avisa quando alguém some. A mensagem de cobrança
                  vem pronta: você copia, cola no Gmail e envia. O Pinbox não envia nada.
                </FeatureCard>
                <FeatureCard
                  icon={<CalendarIcon size={26} />}
                  tileClassName="bg-primary"
                  title="Agenda que se monta sozinha"
                  seek={FEATURE_SEEKS.agenda}
                >
                  Reuniões, entrevistas e prazos que aparecem nos e-mails viram compromissos, com o
                  link para a conversa de origem.
                </FeatureCard>
                <FeatureCard
                  icon={<MagicWand size={28} />}
                  tileClassName="bg-gray-400"
                  tag={{ text: "Novo · IA", className: "bg-cta text-white" }}
                  title="Quadros sugeridos pela IA"
                  seek={FEATURE_SEEKS.suggestions}
                >
                  A IA encontra os assuntos que se repetem nos seus post-its, como um cliente ou um
                  projeto, e sugere um quadro para cada um. Você escolhe o que criar.
                </FeatureCard>
                <FeatureCard
                  icon={<StatsIcon size={26} />}
                  tileClassName="bg-black text-primary"
                  title="Cada minuto, na ponta do lápis"
                  seek={FEATURE_SEEKS.stats}
                >
                  O Stats for nerds mostra quanto tempo de leitura você economizou, dia a dia, e
                  como a IA está acertando.
                </FeatureCard>
              </ul>
            </div>
          </section>

          <section aria-labelledby="trust-h" className="bg-tertiary">
            <div className={`${sectionInner} flex flex-wrap items-start gap-12`}>
              <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
                <h2 id="trust-h" className={h2Class}>
                  Seus e-mails continuam seus.
                </h2>
                <p className="text-body-l">O Pinbox organiza. Quem decide é você.</p>
              </div>
              <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-8">
                <ul className="grid gap-x-8 gap-y-6 nav:grid-cols-2">
                  {promises.map(([lead, rest]) => (
                    <li key={lead} className="flex items-start gap-3 text-body-m">
                      <CheckIcon />
                      <span>
                        <strong>{lead}</strong> {rest}
                      </span>
                    </li>
                  ))}
                </ul>
                {/* PRD 0001 req. 6, kept: what Google's verification reviewers look for. */}
                <div className="flex flex-col gap-2 border-t border-gray-600 pt-6 text-body-s">
                  <p>
                    <strong>Permissão pedida:</strong> somente leitura do Gmail (
                    <code>gmail.readonly</code>).
                  </p>
                  <InlineList title="Ele pode:" items={CAN} label="O Pinbox pode" />
                  <InlineList title="Ele nunca:" items={NEVER} label="O Pinbox nunca" />
                </div>
              </div>
            </div>
          </section>

          <section aria-labelledby="final-h" className="bg-black text-white">
            <div className="mx-auto flex w-full max-w-[1368px] flex-col items-center gap-6 px-4 py-24 text-center nav:px-10">
              <h2
                id="final-h"
                className="max-w-[820px] font-display text-heading-h4 leading-[1.2] nav:text-heading-h2"
              >
                Sua inbox não precisa ser um <span className="text-primary">segundo emprego</span>.
              </h2>
              <p className="max-w-[620px] text-subtitle-s leading-[1.5]">
                Amanhã cedo, em vez de uma pilha de e-mails, você abre um quadro com o que precisa
                de você.
              </p>
              <form action={action} className="flex w-full flex-col items-center">
                <PendingGoogleButton
                  variant="light"
                  label={HERO_LABEL}
                  className="w-full nav:w-auto"
                />
              </form>
              <p className="text-body-s text-gray-700">Sem cadastro e sem senha nova.</p>
            </div>
          </section>
        </main>
        <footer className="bg-black px-4 pb-10 text-center text-body-s text-gray-700">
          <Link
            href={routes.privacy}
            className="text-white underline decoration-secondary decoration-2 underline-offset-[3px]"
          >
            Privacidade
          </Link>
        </footer>
      </LandingVideoProvider>
    </div>
  );
}
