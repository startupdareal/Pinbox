// More made-up mail for the public demo, on top of prisma/seed-data (which stays the size
// the local database needs). Everything here is fictional, in pt-BR, with dates relative to
// when the demo opens:
// - the "Mudança de janeiro" board gets its own threads (moving company, new lease, exit
//   inspection, internet, building rules, home insurance);
// - the board gets a few more notes from the last 7 days;
// - eight weeks of resolved, expired and rejected notes, and skipped mail, so every Stats
//   period has data. Stats counts all of them, whatever their status.

import type { NoteCategory, NoteStatus, RejectReason, SkipReason } from "@/generated/prisma/enums";
import type { Person, SeedExtension, SeedThread } from "../../prisma/seed-data";

const people = {
  bruno: { name: "Bruno Tavares", email: "bruno@mudancarapida.example", company: "Mudança Rápida" },
  fernanda: {
    name: "Fernanda Lima",
    email: "fernanda@larnovo-imoveis.example",
    company: "Lar Novo Imóveis",
  },
  vistoria: {
    name: "Equipe de Vistoria",
    email: "vistoria@harbor-imoveis.example",
    company: "Harbor Imóveis",
  },
  fibra: { name: "Atendimento Fibra+", email: "atendimento@fibramais.example", company: "Fibra+" },
  jacaranda: {
    name: "Administração Ed. Jacarandá",
    email: "adm@edjacaranda.example",
    company: "Ed. Jacarandá",
  },
  paula: {
    name: "Paula Ribeiro",
    email: "paula@protegeseguros.example",
    company: "Protege Seguros",
  },
  tiago: { name: "Tiago Martins", email: "tiago@clientebeta.example", company: "Cliente Beta" },
  aline: { name: "Aline Costa", email: "aline.costa@suaempresa.com.br", company: "Financeiro" },
  gustavo: { name: "Gustavo Rocha", email: "gustavo@agenciaonda.example", company: "Agência Onda" },
  beatriz: { name: "Beatriz Nunes", email: "beatriz@suaempresa.com.br", company: "Jurídico" },
  renata: { name: "Renata Alves", email: "renata@clientegama.example", company: "Cliente Gama" },
  diego: { name: "Diego Ferraz", email: "diego.ferraz@suaempresa.com.br", company: "Engenharia" },
} satisfies Record<string, Person>;

const SMALL = [
  "nenhum",
  "um",
  "dois",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
  "dez",
  "onze",
  "doze",
];

/** "duas pessoas", "um prazo": small numbers in words, as the seed's summary writes them. */
function count(n: number, one: string, many: string, feminine = false): string {
  let word = n < SMALL.length ? SMALL[n] : String(n);
  if (feminine && n === 1) word = "uma";
  if (feminine && n === 2) word = "duas";
  if (feminine && n === 0) word = "nenhuma";
  return `${word} ${n === 1 ? one : many}`;
}

export const demoMoreData: SeedExtension = (kit) => {
  const { HOUR, DAY, ago, ahead, localTime, dayMonth, conversation, note, skipped, add, bot } = kit;
  const pins: { gmailThreadId: string; score: number }[] = [];
  const pin = (gmailThreadId: string, score: number) => pins.push({ gmailThreadId, score });

  // ─── "Mudança de janeiro" ─────────────────────────────────────────────────

  const moveDay = 29;
  const bruno = conversation({ other: people.bruno, count: 3, lastAt: ago(5 * HOUR) });
  pin(
    add(
      "Orçamento da mudança — Rua das Flores",
      bruno,
      note("NEEDS_REPLY", {
        title: "A transportadora precisa da data e do número de caixas",
        summary: `O Bruno segurou o caminhão para ${dayMonth(ahead(moveDay * DAY))} de manhã, mas só confirma com a data final e quantas caixas você vai precisar. O orçamento é R$ 3.800 com montagem dos móveis.`,
        messages: bruno,
        gists: [
          "Mandou o orçamento com e sem montagem dos móveis.",
          "Você escolheu a opção com montagem.",
          "Pediu a data final e o número de caixas.",
        ],
        waiting: [
          { text: "Confirmar a data da mudança", askedAt: ago(5 * HOUR) },
          { text: "Dizer quantas caixas você precisa", askedAt: ago(5 * HOUR) },
        ],
        events: [
          {
            title: "Mudança: carregamento na Rua das Flores",
            start: localTime(moveDay, "08:00"),
            end: localTime(moveDay, "13:00"),
            allDay: false,
            location: "Rua das Flores, 120",
            participants: ["Bruno Tavares"],
            status: "PROPOSED",
            reason: "O Bruno reservou o caminhão nesse horário, se você confirmar.",
          },
        ],
        why: ["O Bruno fez duas perguntas diretas a você.", "A reserva do caminhão depende disso."],
      }),
    ),
    0.95,
  );

  const signBy = ahead(6 * DAY);
  const fernanda = conversation({
    other: people.fernanda,
    count: 4,
    lastAt: ago(26 * HOUR),
    attachments: ["Contrato-locacao-Rua-das-Flores.pdf"],
  });
  pin(
    add(
      "Contrato de locação — apartamento novo",
      fernanda,
      note("NEEDS_ACTION", {
        title: "Assinar o contrato do apartamento novo",
        summary: `A Fernanda mandou o contrato final pelo portal de assinatura. As chaves só saem depois da assinatura, até ${dayMonth(signBy)}.`,
        messages: fernanda,
        gists: [
          "Mandou a minuta do contrato.",
          "Você pediu para incluir a vaga de garagem.",
          "Incluiu a vaga e ajustou o reajuste.",
          "Mandou a versão final para assinar.",
        ],
        task: "assinar o contrato no portal",
        actionKind: "SIGN",
        due: signBy,
        keyDates: [{ date: signBy, label: "Prazo para assinar" }],
        why: ["Pede uma assinatura sua.", "Tem prazo."],
      }),
    ),
    0.93,
  );

  const vistoria = conversation({ other: people.vistoria, count: 2, lastAt: ago(2 * DAY + HOUR) });
  pin(
    add(
      "Vistoria de saída do apartamento",
      vistoria,
      note("NEEDS_ACTION", {
        title: "Escolher o horário da vistoria de saída",
        summary:
          "A Harbor marcou a vistoria de saída para depois da mudança e pediu que você confirme um dos dois horários. O apartamento precisa estar vazio e pintado.",
        messages: vistoria,
        gists: ["Ofereceu dois horários para a vistoria.", "Lembrou que a pintura é sua."],
        task: "confirmar um dos horários da vistoria",
        actionKind: "BOOK",
        events: [
          {
            title: "Vistoria de saída (Harbor)",
            start: localTime(moveDay + 3, "14:00"),
            end: localTime(moveDay + 3, "15:30"),
            allDay: false,
            location: "Apartamento atual",
            participants: ["Equipe de Vistoria"],
            status: "PROPOSED",
            reason: "A Harbor sugeriu esse horário e espera sua confirmação.",
          },
        ],
        why: ["Pede que você escolha um horário."],
      }),
    ),
    0.9,
  );

  const fibra = conversation({ other: people.fibra, count: 2, lastAt: ago(3 * DAY) });
  pin(
    add(
      "Mudança de endereço da sua internet",
      fibra,
      note("NEEDS_ACTION", {
        title: "Agendar a instalação da internet no endereço novo",
        summary:
          "A Fibra+ transfere o plano sem multa, mas a instalação precisa ser agendada com 5 dias úteis de antecedência pelo app.",
        messages: fibra,
        gists: ["Você pediu a transferência.", "Explicou como agendar a instalação."],
        task: "agendar a instalação pelo app",
        actionKind: "BOOK",
        why: ["Pede uma ação com antecedência."],
      }),
    ),
    0.84,
  );

  const regras = conversation({ other: people.jacaranda, count: 1, lastAt: ago(4 * DAY) });
  pin(
    add(
      "Boas-vindas e regras de mudança — Ed. Jacarandá",
      regras,
      note("GOOD_TO_KNOW", {
        title: "Regras de mudança do prédio novo",
        summary:
          "Mudanças só de segunda a sábado, das 8h às 17h, com o elevador de serviço reservado 48 horas antes na portaria.",
        messages: regras,
        gists: ["Mandou as boas-vindas e as regras de mudança."],
        why: ["Afeta a mudança que você está planejando."],
      }),
    ),
    0.78,
  );

  const insuranceEnd = ahead(12 * DAY);
  const paula = conversation({ other: people.paula, count: 2, lastAt: ago(6 * DAY) });
  pin(
    add(
      "Proposta de seguro residencial",
      paula,
      note("DEADLINE", {
        title: "Proposta do seguro residencial vence em breve",
        summary: `A Paula mandou a proposta do seguro para o endereço novo: R$ 39 por mês, com cobertura de mudança. O preço vale até ${dayMonth(insuranceEnd)}.`,
        messages: paula,
        gists: ["Você pediu uma cotação.", "Mandou a proposta com o prazo."],
        due: insuranceEnd,
        keyDates: [{ date: insuranceEnd, label: "Validade da proposta" }],
        why: ["A proposta tem data de validade."],
      }),
    ),
    0.8,
  );

  const caixas = conversation({ other: people.bruno, count: 2, lastAt: ago(2 * DAY + 6 * HOUR) });
  pin(
    add(
      "Caixas e material de embalagem",
      caixas,
      note("NEEDS_REPLY", {
        title: "Quantas caixas de papelão entregar antes",
        summary: "O Bruno perguntou se pode deixar 30 caixas na semana anterior à mudança.",
        messages: caixas,
        gists: ["Perguntou sobre a entrega das caixas.", "Você respondeu que sim."],
        why: ["Pergunta direta."],
        status: "DONE",
      }),
    ),
    0.74,
  );

  // ─── More of the board: the last 7 days ───────────────────────────────────

  const tiago = conversation({ other: people.tiago, count: 3, lastAt: ago(7 * HOUR) });
  add(
    "Apresentação de resultados — Cliente Beta",
    tiago,
    note("NEEDS_REPLY", {
      title: "O Cliente Beta quer remarcar a apresentação",
      summary:
        "O Tiago não pode na quinta e sugeriu segunda às 15h. Ele também pediu os números de novembro antes da reunião.",
      messages: tiago,
      gists: [
        "Confirmou a apresentação de quinta.",
        "Você mandou a pauta.",
        "Pediu para remarcar e os números de novembro.",
      ],
      waiting: [{ text: "Responder se segunda às 15h funciona", askedAt: ago(7 * HOUR) }],
      events: [
        {
          title: "Apresentação de resultados — Cliente Beta",
          start: localTime(kit.daysUntil(1), "15:00"),
          end: localTime(kit.daysUntil(1), "16:00"),
          allDay: false,
          location: "Google Meet",
          participants: ["Tiago Martins"],
          status: "AWAITING_REPLY",
          reason: "O Tiago sugeriu esse horário e espera sua resposta.",
        },
      ],
      why: ["O Tiago fez uma pergunta direta.", "Envolve uma reunião com cliente."],
    }),
  );

  const reembolso = conversation({ other: people.aline, count: 1, lastAt: ago(30 * HOUR) });
  add(
    "Reembolso da viagem a Curitiba",
    reembolso,
    note("NEEDS_ACTION", {
      title: "Preencher o pedido de reembolso da viagem",
      summary:
        "A Aline precisa do formulário de reembolso com as notas fiscais da viagem a Curitiba para pagar na próxima folha.",
      messages: reembolso,
      gists: ["Mandou o formulário e a lista de notas."],
      task: "preencher o formulário com as notas",
      actionKind: "FORM",
      why: ["Pede um formulário seu."],
    }),
  );

  const reviewBy = ahead(4 * DAY);
  const aditivo = conversation({
    other: people.beatriz,
    count: 2,
    lastAt: ago(2 * DAY + 2 * HOUR),
  });
  add(
    "Aditivo do contrato Northwind",
    aditivo,
    note("DEADLINE", {
      title: "Revisar o aditivo do contrato da Northwind",
      summary: `O jurídico ajustou a cláusula de reajuste e precisa da sua revisão até ${dayMonth(reviewBy)} para enviar à Dana.`,
      messages: aditivo,
      gists: ["Mandou o aditivo com as mudanças marcadas.", "Lembrou do prazo."],
      due: reviewBy,
      keyDates: [{ date: reviewBy, label: "Revisão do aditivo" }],
      why: ["Tem prazo.", "Afeta um contrato em renovação."],
    }),
  );

  const onda = conversation({ other: people.gustavo, count: 1, lastAt: ago(5 * DAY) });
  add(
    "No ar: o novo site da Gama",
    onda,
    note("GOOD_TO_KNOW", {
      title: "O novo site do Cliente Gama está no ar",
      summary:
        "A Agência Onda publicou o site e mandou os primeiros números: 30% mais contatos na primeira semana.",
      messages: onda,
      gists: ["Avisou do lançamento com os primeiros números."],
      why: ["Notícia de um projeto seu."],
    }),
  );

  const briefing = conversation({ other: people.gustavo, count: 4, lastAt: ago(4 * DAY) });
  add(
    "Briefing da campanha de verão",
    briefing,
    note("NEEDS_REPLY", {
      title: "Aprovar o briefing da campanha de verão",
      summary: "O Gustavo pediu sua aprovação do briefing para começar as peças.",
      messages: briefing,
      gists: ["Mandou o briefing.", "Você pediu ajustes.", "Mandou a versão 2.", "Você aprovou."],
      why: ["Pedia sua aprovação."],
      status: "DONE",
    }),
  );

  const informe = conversation({ other: people.aline, count: 1, lastAt: ago(6 * DAY) });
  add(
    "Informe de rendimentos disponível",
    informe,
    note("NEEDS_ACTION", {
      title: "Baixar o informe de rendimentos",
      summary: "O informe de rendimentos do ano está disponível no portal do colaborador.",
      messages: informe,
      gists: ["Avisou que o informe está no portal."],
      task: "baixar o informe no portal",
      actionKind: "DOWNLOAD",
      why: ["Pede uma ação."],
      status: "DONE",
    }),
  );

  const webinar = conversation({ other: people.renata, count: 1, lastAt: ago(26 * HOUR) });
  add(
    "Convite: webinar de vendas B2B",
    webinar,
    note("NEEDS_REPLY", {
      title: "A Renata quer saber se você vai ao webinar",
      summary: "Convite para um webinar de vendas, sem pergunta direta a você.",
      messages: webinar,
      gists: ["Mandou o convite do webinar."],
      why: ["Parecia pedir uma resposta."],
      status: "REJECTED",
      rejectReasons: ["WRONG_CATEGORY"],
    }),
  );

  // ─── Eight weeks of history, for every Stats period ───────────────────────

  const crew: Person[] = [
    people.tiago,
    people.aline,
    people.gustavo,
    people.beatriz,
    people.renata,
    people.diego,
  ];
  const history: [Exclude<NoteCategory, "SKIPPED">, string][] = [
    ["NEEDS_REPLY", "Pauta da reunião com o Cliente Gama"],
    ["NEEDS_ACTION", "Enviar a nota fiscal de outubro"],
    ["DEADLINE", "Prazo do relatório de horas"],
    ["GOOD_TO_KNOW", "Nova política de viagens"],
    ["NEEDS_REPLY", "Escolher a data do offsite"],
    ["NEEDS_ACTION", "Atualizar os dados bancários"],
    ["DEADLINE", "Fechamento do orçamento do 1º tri"],
    ["NEEDS_REPLY", "Revisão do contrato da Agência Onda"],
    ["GOOD_TO_KNOW", "Resultados do teste A/B"],
    ["NEEDS_ACTION", "Assinar a ata da reunião"],
    ["NEEDS_REPLY", "Proposta de parceria do Cliente Beta"],
    ["DEADLINE", "Renovação do domínio do site"],
    ["GOOD_TO_KNOW", "Novo integrante no time de dados"],
    ["NEEDS_REPLY", "Dúvida sobre a integração de pagamentos"],
    ["NEEDS_ACTION", "Responder a pesquisa de fornecedores"],
    ["DEADLINE", "Entrega das metas individuais"],
    ["NEEDS_REPLY", "Feedback do workshop de produto"],
    ["GOOD_TO_KNOW", "Mudança no plano de saúde"],
    ["NEEDS_ACTION", "Baixar os relatórios do trimestre"],
    ["NEEDS_REPLY", "Convite para o painel de inovação"],
    ["DEADLINE", "Pagamento do fornecedor de nuvem"],
    ["NEEDS_REPLY", "Ajustes no cronograma do projeto"],
    ["GOOD_TO_KNOW", "Lançamento da versão 3.2"],
    ["NEEDS_ACTION", "Cadastrar o novo fornecedor"],
    ["NEEDS_REPLY", "Aprovação das férias de janeiro"],
    ["DEADLINE", "Inscrição no evento de março"],
    ["NEEDS_REPLY", "Orçamento de brindes de fim de ano"],
    ["GOOD_TO_KNOW", "Recorde de vendas em outubro"],
    ["NEEDS_ACTION", "Enviar os documentos da auditoria"],
    ["NEEDS_REPLY", "Contraproposta do Cliente Gama"],
    ["DEADLINE", "Declaração do imposto do 2º tri"],
    ["NEEDS_REPLY", "Planejamento da sprint de dezembro"],
    ["GOOD_TO_KNOW", "Novo escritório em Recife"],
    ["NEEDS_ACTION", "Revisar o acesso dos estagiários"],
    ["NEEDS_REPLY", "Escolha da ferramenta de CRM"],
    ["DEADLINE", "Renovação do certificado digital"],
  ];
  const rejectedReasons: RejectReason[][] = [
    ["BAD_SUMMARY"],
    ["WRONG_CATEGORY"],
    ["OUT_OF_PERIOD"],
    ["BAD_SUMMARY", "WRONG_CATEGORY"],
  ];
  history.forEach(([category, subject], i) => {
    // From 8 to 56 days ago, about 1.4 days apart, at different hours.
    const daysAgo = 8 + Math.round((i * 48) / (history.length - 1));
    const lastAt = ago(daysAgo * DAY + (2 + (i % 7)) * HOUR);
    const messages = conversation({ other: crew[i % crew.length], count: 1 + (i % 5), lastAt });
    const rejected = i % 9 === 4;
    const status: NoteStatus = rejected
      ? "REJECTED"
      : category === "GOOD_TO_KNOW"
        ? "EXPIRED"
        : "DONE";
    const due = category === "DEADLINE" ? new Date(lastAt.getTime() + 6 * DAY) : undefined;
    add(
      subject,
      messages,
      note(category, {
        title: subject,
        summary: `Resumo de ${subject.toLowerCase()}.`,
        messages,
        gists: [],
        why: ["Exemplo das últimas semanas."],
        task: category === "NEEDS_ACTION" ? subject.toLowerCase() : undefined,
        due,
        keyDates: due ? [{ date: due, label: "Prazo" }] : [],
        status,
        rejectReasons: rejected ? rejectedReasons[i % rejectedReasons.length] : undefined,
      }),
    );
  });

  // Skipped mail over the same eight weeks: about one a day, for the Ignorados slice.
  const senders: [string, SkipReason, Person][] = [
    [
      "Sua newsletter semanal de marketing",
      "NEWSLETTER",
      bot("Marketing Semanal", "news@mktsemanal.example"),
    ],
    [
      "Alerta de login em um novo dispositivo",
      "NOTIFICATION",
      bot("Conta Segura", "no-reply@contasegura.example"),
    ],
    ["Recibo da sua corrida", "RECEIPT", bot("App de Transporte", "recibos@transporte.example")],
    ["Só hoje: frete grátis em tudo", "PROMOTION", bot("Loja Online", "ofertas@loja.example")],
    [
      "Resumo semanal do seu repositório",
      "NOTIFICATION",
      bot("Code Host", "noreply@codehost.example"),
    ],
    [
      "Podcast novo: o futuro do trabalho",
      "NEWSLETTER",
      bot("Rádio Gestão", "contato@radiogestao.example"),
    ],
    ["Sua fatura do celular chegou", "RECEIPT", bot("Telefonia", "fatura@telefonia.example")],
    ["Cupom de 15% para você", "PROMOTION", bot("Café Bom", "promo@cafebom.example")],
  ];
  for (let day = 1; day <= 56; day += 1) {
    const [subject, reason, sender] = senders[day % senders.length];
    add(
      subject,
      conversation({
        other: sender,
        count: 1,
        lastAt: ago(day * DAY + (day % 9) * HOUR),
        labels: [reason === "PROMOTION" ? "CATEGORY_PROMOTIONS" : "CATEGORY_UPDATES"],
      }),
      skipped(subject, reason),
    );
  }

  return {
    people: Object.values(people),
    pins,
    dailySummary: (threads) => dailySummary(threads, ago(7 * DAY), pins.length),
  };
};

/** The board's open notes from the last 7 days, told in one paragraph. */
function dailySummary(threads: readonly SeedThread[], since: Date, moving: number): string {
  const recent = threads.filter((t) => t.messages.at(-1)!.sentAt >= since);
  const open = recent.flatMap((t) =>
    t.note && t.note.category !== "SKIPPED" && t.note.status === "OPEN" ? [t.note] : [],
  );
  const of = (category: NoteCategory) => open.filter((n) => n.category === category).length;
  return [
    `O Pinbox leu ${recent.length} e-mails novos. ${open.length} deles importam:`,
    `${count(of("NEEDS_REPLY"), "pessoa espera", "pessoas esperam", true)} sua resposta,`,
    `${count(of("NEEDS_ACTION"), "pede", "pedem")} uma ação que não é responder,`,
    `${count(of("DEADLINE"), "prazo vence", "prazos vencem")} nas próximas semanas e algumas novidades valem a pena saber.`,
    `A mudança de janeiro já tem ${moving} e-mails no quadro dela.`,
    "Newsletters, recibos e notificações ficam em Ignorados.",
  ].join(" ");
}
