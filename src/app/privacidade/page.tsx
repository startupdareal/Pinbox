import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CAN, NEVER } from "@/components/auth/LandingView";
import { LogoMark } from "@/components/icons";
import { routes } from "@/lib/routes";

// The privacy page (PRD 0006 req. 32, D158): the promises the app already makes, and who
// at Pinbox can see what. Public and static. The full policy text and its legal review
// are waiting for the owner.

export const metadata: Metadata = {
  title: "Privacidade",
  description: "O que o Pinbox faz com os dados da sua conta e do seu Gmail.",
};

const sections: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "gmail",
    title: "Só leitura do Gmail",
    body: (
      <>
        <p>
          O Pinbox pede uma única permissão ao Google: ler o seu Gmail (<code>gmail.readonly</code>
          ). Nenhuma outra.
        </p>
        <p>
          <strong>Ele pode:</strong> {CAN.join("; ").toLowerCase()}.
        </p>
        <p>
          <strong>Ele nunca:</strong> {NEVER.join("; ").toLowerCase()}.
        </p>
      </>
    ),
  },
  {
    id: "guardado",
    title: "O que fica guardado",
    body: (
      <p>
        O corpo dos seus e-mails não fica guardado. O Pinbox guarda o que monta o seu quadro:
        assuntos, remetentes, destinatários, datas e os post-its que a IA escreve. O acesso ao
        Google e a chave da sua IA ficam guardados criptografados.
      </p>
    ),
  },
  {
    id: "ia",
    title: "Você escolhe a IA",
    body: (
      <p>
        Os e-mails são resumidos pelo provedor de IA que você conectou, com a sua chave. O Pinbox
        não manda o conteúdo dos seus e-mails para nenhum outro lugar.
      </p>
    ),
  },
  {
    id: "equipe",
    title: "O que a equipe do Pinbox vê",
    body: (
      <p>
        Para atender quem pede ajuda, a equipe de suporte pode ver os dados da sua conta: nome,
        e-mail, a situação das conexões com o Gmail e com a IA, e contagens de uso. Nunca o conteúdo
        dos seus e-mails. Cada acesso a esses dados fica registrado.
      </p>
    ),
  },
  {
    id: "medicao",
    title: "Sem rastreamento",
    body: (
      <p>
        O Pinbox não usa ferramentas de análise de terceiros nem cookies de rastreamento. Conta
        visitas e cadastros sem guardar o seu endereço IP.
      </p>
    ),
  },
  {
    id: "saida",
    title: "Saiu, apagou",
    body: (
      <p>
        Em Configurações, “Desconectar Gmail” encerra o acesso ao Google e apaga do Pinbox os dados
        que vieram dos seus e-mails.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-white text-black">
      <header className="mx-auto flex w-full max-w-[880px] items-center px-4 py-6 nav:px-10 nav:py-8">
        <Link
          href={routes.login}
          className="flex items-center gap-2"
          aria-label="Pinbox, página inicial"
        >
          <LogoMark />
          <span className="font-display text-content-l font-bold">Pinbox</span>
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-10 px-4 pb-20 nav:px-10">
        <div className="flex flex-col gap-4">
          <h1 className="font-display text-heading-h4 leading-[1.2] nav:text-heading-h3">
            Privacidade
          </h1>
          <p className="text-body-l">
            O que o Pinbox faz com os dados da sua conta e do seu Gmail.
          </p>
        </div>
        {sections.map((section) => (
          <section
            key={section.id}
            aria-labelledby={`${section.id}-h`}
            className="flex flex-col gap-3 text-body-m"
          >
            <h2 id={`${section.id}-h`} className="font-display text-content-l">
              {section.title}
            </h2>
            {section.body}
          </section>
        ))}
        <p className="text-body-s">
          <Link
            href={routes.login}
            className="underline decoration-secondary decoration-2 underline-offset-[3px]"
          >
            Voltar para a página inicial
          </Link>
        </p>
      </main>
    </div>
  );
}
