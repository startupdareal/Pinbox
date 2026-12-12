// Fake data for building the screens before Gmail and the LLM are connected (task 1.9).
// Based on the design canvas's sample board. All dates are relative to `now`, so the
// board always looks fresh. Every person, company and email here is made up.
//
// Pure data: no database access. prisma/seed.ts writes it; prisma/seed-data.test.ts
// checks it against the PRD's rules (lengths, categories, one note per thread).

import type {
  ActionKind,
  AnalysisState,
  CalendarEventStatus,
  NoteCategory,
  NoteOverride,
  NoteStatus,
  RejectReason,
  SkipReason,
} from "../src/generated/prisma/enums";

export const SEED_USER_EMAIL = "voce@suaempresa.com.br";
export const SEED_TIME_ZONE = "America/Sao_Paulo";
export const SEED_PROMPT_VERSION = "classify-thread.v1";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Person = { name: string; email: string; company?: string };

const me: Person = { name: "Você", email: SEED_USER_EMAIL };
const people = {
  dana: { name: "Dana Reyes", email: "dana.reyes@northwind.example", company: "Northwind" },
  rh: { name: "Time de Pessoas", email: "pessoas@suaempresa.com.br", company: "Sua empresa" },
  marco: {
    name: "Marco Lindqvist",
    email: "marco@lindqvist-contabil.example",
    company: "Lindqvist Contabilidade",
  },
  priya: { name: "Priya Natarajan", email: "priya@suaempresa.com.br", company: "Recrutamento" },
  sam: { name: "Sam Okafor", email: "sam.okafor@suaempresa.com.br", company: "Produto" },
  harbor: {
    name: "Harbor Imóveis",
    email: "contratos@harbor-imoveis.example",
    company: "Harbor Imóveis",
  },
  lena: { name: "Lena Fischer", email: "lena@fischer-design.example", company: "Fischer Design" },
  acme: { name: "Acme Financeiro", email: "financeiro@acme.example", company: "Acme" },
  julia: { name: "Júlia Prado", email: "julia.prado@suaempresa.com.br", company: "Eventos" },
  rafael: { name: "Rafael Souza", email: "rafael@parceiro.example", company: "Parceiro Digital" },
  carlos: {
    name: "Carlos Mendes",
    email: "carlos@fornecedora.example",
    company: "Fornecedora XYZ",
  },
} satisfies Record<string, Person>;

export type SeedMessage = {
  gmailMessageId: string;
  sentAt: Date;
  from: Person;
  to: Person[];
  cc: Person[];
  isFromUser: boolean;
  labelIds: string[];
  attachmentNames: string[];
};

/** The LLM's stored output (PRD req. 18). Field names follow the PRD. */
export type SeedOutput = {
  category: NoteCategory;
  title: string;
  summary: string;
  task: string | null;
  action_kind: ActionKind | null;
  due_date: string | null;
  waiting_on_you: { text: string; asked_on: string }[];
  key_dates: { date: string; label: string }[];
  timeline: { from: string; date: string; gist: string }[];
  why_flagged: string[];
};

/** An appointment the AI found in the thread (PRD 0002 req. 41). Deadlines come from dueDate. */
export type SeedEvent = {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  participants: string[];
  status: Exclude<CalendarEventStatus, "DEADLINE">;
  reason: string;
};

export type SeedNote = {
  category: NoteCategory;
  llmCategory: NoteCategory;
  skipReason: SkipReason | null;
  actionKind: ActionKind | null;
  title: string;
  summary: string;
  task: string | null;
  dueDate: Date | null;
  output: SeedOutput | null;
  status: NoteStatus;
  override: NoteOverride;
  /** Characters of the cleaned conversation (PRD 0002 req. 28); 0 for the fallback note. */
  threadChars: number;
  /** For REJECTED notes: the "Onde erramos?" answer (req. 16). */
  rejectReasons: RejectReason[];
  events: SeedEvent[];
};

export type SeedThread = {
  gmailThreadId: string;
  subject: string;
  messages: SeedMessage[];
  analysisState: AnalysisState;
  note: SeedNote | null;
};

/**
 * A waiting cycle of an "Aguardando resposta" thread (PRD 0005). Only the public demo adds
 * them (src/demo/more-data.ts); `pnpm db:seed` has none, so its board has no such notes.
 */
export type SeedFollowUp = {
  gmailThreadId: string;
  /** The user's email that asked for something. */
  sentAt: Date;
  waitFor: string;
  recipient: Person;
  /** Follow-ups already made, oldest first. */
  nudges: { at: Date; offChannel: boolean }[];
  /** The demo's fixed "Cobrar" text: the real app writes it each time and never stores it. */
  nudgeText: string;
  /** An automatic reply ("estou fora"): the post-it keeps waiting (PRD 0005 req. 15). */
  autoReplyAt?: Date;
  /** When the reply came: the cycle is ANSWERED and its note resolved. */
  answeredAt?: Date;
};

export type SeedData = {
  threads: SeedThread[];
  followUps: SeedFollowUp[];
  /** Contacts not reachable from a thread, e.g. "Sem contato" (no email in 30 days). */
  extraContacts: { person: Person; lastEmailAt: Date; emailsFromUser: number }[];
  companies: Record<string, string>;
  customBoard: { name: string; goal: string; pins: { gmailThreadId: string; score: number }[] };
  dailySummary: { periodStart: Date; text: string };
};

/**
 * The seed's helpers, for a caller that adds threads of its own after the seed's (the
 * public demo does). Threads added here come last, so the seed's own keep their order.
 */
export type SeedKit = {
  me: Person;
  HOUR: number;
  DAY: number;
  ago: (ms: number) => Date;
  ahead: (ms: number) => Date;
  localTime: (days: number, hhmm: string) => Date;
  daysUntil: (weekday: number) => number;
  dayMonth: (date: Date) => string;
  conversation: (opts: {
    other: Person;
    count: number;
    lastAt: Date;
    spacing?: number;
    lastFrom?: "other" | "me";
    labels?: string[];
    attachments?: string[];
  }) => SeedMessage[];
  note: (
    category: Exclude<NoteCategory, "SKIPPED">,
    fields: {
      title: string;
      summary: string;
      messages: SeedMessage[];
      gists: string[];
      why: string[];
      task?: string;
      actionKind?: ActionKind;
      due?: Date;
      waiting?: { text: string; askedAt: Date }[];
      keyDates?: { date: Date; label: string }[];
      status?: NoteStatus;
      events?: SeedEvent[];
      rejectReasons?: RejectReason[];
    },
  ) => SeedNote;
  skipped: (subject: string, reason: SkipReason) => SeedNote;
  add: (
    subject: string,
    messages: SeedMessage[],
    n: SeedNote | null,
    state?: AnalysisState,
  ) => string;
  bot: (name: string, email: string) => Person;
};

export type SeedExtension = (kit: SeedKit) => {
  /** People with a company, for the Contacts list. */
  people?: Person[];
  /** More threads pinned to "Mudança de janeiro". */
  pins?: { gmailThreadId: string; score: number }[];
  /** The daily summary's text, from every thread (the seed's own text counts only its notes). */
  dailySummary?: (threads: readonly SeedThread[]) => string;
  /** "Aguardando resposta" cycles of threads it added. */
  followUps?: SeedFollowUp[];
};

/** "2026-12-14" in São Paulo, for dates inside the LLM output. */
function isoDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: SEED_TIME_ZONE }).format(date);
}

/** Midnight UTC of the São Paulo calendar day: how Postgres DATE values arrive. */
function dateOnly(date: Date): Date {
  return new Date(`${isoDay(date)}T00:00:00Z`);
}

function dayMonth(date: Date): string {
  const [, month, day] = isoDay(date).split("-");
  return `${day}/${month}`;
}

/** Days of conversation text per message, roughly: a business email after cleaning. */
const CHARS_PER_MESSAGE = 1650;

export function buildSeed(now: Date, extend?: SeedExtension): SeedData {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const ahead = (ms: number) => new Date(now.getTime() + ms);
  /** A São Paulo wall-clock time, `days` local days from today (UTC−3, no DST since 2019). */
  const localTime = (days: number, hhmm: string) =>
    new Date(`${isoDay(ahead(days * DAY))}T${hhmm}:00-03:00`);
  /** Days from today to the next given weekday (0 = Sunday), 1 to 7. */
  const daysUntil = (weekday: number) => {
    for (let days = 1; days <= 7; days += 1) {
      if (new Date(`${isoDay(ahead(days * DAY))}T12:00:00Z`).getUTCDay() === weekday) return days;
    }
    return 7;
  };
  let counter = 0;
  const gmailId = () => `seed${(++counter).toString(16).padStart(12, "0")}`;

  /**
   * A thread whose messages alternate between `other` and the user, ending at `lastAt`.
   * `lastFrom` decides who sent the newest message.
   */
  function conversation(opts: {
    other: Person;
    count: number;
    lastAt: Date;
    spacing?: number;
    lastFrom?: "other" | "me";
    labels?: string[];
    attachments?: string[];
  }): SeedMessage[] {
    const threadId = gmailId();
    const spacing = opts.spacing ?? 3 * HOUR;
    return Array.from({ length: opts.count }, (_, i) => {
      // i = count-1 is the newest. Count back from it, alternating senders.
      const fromNewest = opts.count - 1 - i;
      const newestFromUser = opts.lastFrom === "me";
      const fromUser = fromNewest % 2 === 0 ? newestFromUser : !newestFromUser;
      const from = fromUser ? me : opts.other;
      const to = fromUser ? opts.other : me;
      return {
        gmailMessageId: `${threadId}m${i}`,
        sentAt: new Date(opts.lastAt.getTime() - fromNewest * spacing),
        from,
        to: [to],
        cc: [],
        isFromUser: fromUser,
        labelIds: fromUser ? ["SENT"] : ["INBOX", ...(opts.labels ?? [])],
        attachmentNames: i === opts.count - 1 ? (opts.attachments ?? []) : [],
      };
    });
  }

  function timeline(messages: SeedMessage[], gists: string[]): SeedOutput["timeline"] {
    return messages.map((m, i) => ({
      from: m.from.name,
      date: m.sentAt.toISOString(),
      gist: gists[i] ?? "Acompanhou a conversa.",
    }));
  }

  function note(
    category: Exclude<NoteCategory, "SKIPPED">,
    fields: {
      title: string;
      summary: string;
      messages: SeedMessage[];
      gists: string[];
      why: string[];
      task?: string;
      actionKind?: ActionKind;
      due?: Date;
      waiting?: { text: string; askedAt: Date }[];
      keyDates?: { date: Date; label: string }[];
      status?: NoteStatus;
      events?: SeedEvent[];
      rejectReasons?: RejectReason[];
    },
  ): SeedNote {
    const output: SeedOutput = {
      category,
      title: fields.title,
      summary: fields.summary,
      task: fields.task ?? null,
      action_kind: fields.actionKind ?? null,
      due_date: fields.due ? isoDay(fields.due) : null,
      waiting_on_you: (fields.waiting ?? []).map((w) => ({
        text: w.text,
        asked_on: isoDay(w.askedAt),
      })),
      key_dates: (fields.keyDates ?? []).map((k) => ({ date: isoDay(k.date), label: k.label })),
      timeline: timeline(fields.messages, fields.gists),
      why_flagged: fields.why,
    };
    return {
      category,
      llmCategory: category,
      skipReason: null,
      actionKind: fields.actionKind ?? null,
      title: fields.title,
      summary: fields.summary,
      task: fields.task ?? null,
      dueDate: fields.due ? dateOnly(fields.due) : null,
      output,
      status: fields.status ?? "OPEN",
      override: "NONE",
      threadChars: fields.messages.length * CHARS_PER_MESSAGE,
      rejectReasons: fields.rejectReasons ?? [],
      events: fields.events ?? [],
    };
  }

  function skipped(subject: string, reason: SkipReason): SeedNote {
    return {
      category: "SKIPPED",
      llmCategory: "SKIPPED",
      skipReason: reason,
      actionKind: null,
      title: subject.slice(0, 60),
      summary: "",
      task: null,
      dueDate: null,
      output: null,
      status: "OPEN",
      override: "NONE",
      threadChars: CHARS_PER_MESSAGE,
      rejectReasons: [],
      events: [],
    };
  }

  const threads: SeedThread[] = [];
  function add(
    subject: string,
    messages: SeedMessage[],
    n: SeedNote | null,
    state?: AnalysisState,
  ) {
    const gmailThreadId = messages[0].gmailMessageId.replace(/m\d+$/, "");
    threads.push({
      gmailThreadId,
      subject,
      messages,
      analysisState: state ?? (n ? "DONE" : "PENDING"),
      note: n,
    });
    return gmailThreadId;
  }

  // ─── The design's eight notes ─────────────────────────────────────────────

  const priceLock = ahead(3 * DAY);
  const dana = conversation({ other: people.dana, count: 5, lastAt: ago(2 * HOUR) });
  // Overlaps the interview on purpose, so the Agenda's side-by-side layout has a case.
  const danaCall: SeedEvent = {
    title: "Call de renovação com a Northwind",
    start: localTime(daysUntil(4), "10:30"),
    end: localTime(daysUntil(4), "11:00"),
    allDay: false,
    location: "Zoom (link no e-mail)",
    participants: ["Dana Reyes"],
    status: "AWAITING_REPLY",
    reason: "A Dana sugeriu uma call para fechar a renovação e espera sua resposta.",
  };
  add(
    "Renovação Northwind — 1º trimestre",
    dana,
    note("NEEDS_REPLY", {
      title: "A Northwind quer um sim para a renovação do 1º tri",
      summary: `A Dana pediu que você confirme o upgrade de 3 licenças. O preço fica travado se você assinar até ${dayMonth(priceLock)}; depois disso, sobe 8%.`,
      messages: dana,
      gists: [
        "Enviou a proposta de renovação com 3 licenças a mais.",
        "Você pediu o preço com desconto anual.",
        "Mandou o preço novo e o prazo para travar o valor.",
        "Você disse que ia confirmar com o time.",
        "Perguntou se pode seguir com o upgrade.",
      ],
      waiting: [{ text: "Confirmar o upgrade de 3 licenças", askedAt: ago(2 * HOUR) }],
      keyDates: [{ date: priceLock, label: "Último dia com o preço travado" }],
      events: [danaCall],
      why: ["A Dana fez uma pergunta direta a você.", "Há um prazo de preço."],
    }),
  );

  const enrollmentEnd = ahead(9 * DAY);
  const rh = conversation({ other: people.rh, count: 2, lastAt: ago(4 * HOUR), lastFrom: "other" });
  add(
    "Inscrição no plano de saúde 2027",
    rh,
    note("NEEDS_ACTION", {
      title: `Inscrição no plano de saúde fecha em ${dayMonth(enrollmentEnd)}`,
      summary:
        "O RH precisa que você escolha um plano de saúde e confirme seus dependentes no portal de benefícios. Não precisa responder; o formulário está no link do e-mail.",
      task: "preencher o formulário de inscrição",
      actionKind: "FORM",
      due: enrollmentEnd,
      messages: rh,
      gists: ["Você perguntou quando abre a inscrição.", "Enviou o link do formulário e o prazo."],
      keyDates: [{ date: enrollmentEnd, label: "Fim da inscrição" }],
      why: ["Pede que você preencha um formulário.", "Tem data limite."],
    }),
  );

  const taxDue = ahead(5 * DAY);
  const marco = conversation({ other: people.marco, count: 3, lastAt: ago(26 * HOUR) });
  add(
    "Documentos do 4º trimestre",
    marco,
    note("DEADLINE", {
      title: "Seu contador precisa dos documentos do 4º tri",
      summary:
        "O Marco precisa das notas fiscais do último trimestre e do informe de rendimentos assinado até segunda para entregar no prazo.",
      due: taxDue,
      messages: marco,
      gists: [
        "Lembrou que o fechamento do trimestre está chegando.",
        "Você perguntou o que falta.",
        "Listou os documentos e a data limite.",
      ],
      keyDates: [{ date: taxDue, label: "Entrega dos documentos" }],
      why: ["Tem uma data limite.", "Depende de documentos seus."],
    }),
  );

  const priya = conversation({ other: people.priya, count: 4, lastAt: ago(5 * HOUR) });
  add(
    "Entrevistas — vaga de engenharia",
    priya,
    note("NEEDS_REPLY", {
      title: "Entrevistas remarcadas para quinta",
      summary:
        "A Priya propôs quinta às 10h em vez de quarta e perguntou se você ainda conduz a etapa de system design.",
      messages: priya,
      gists: [
        "Mandou a agenda das entrevistas.",
        "Você confirmou a quarta-feira.",
        "Avisou que um candidato pediu outro dia.",
        "Propôs quinta às 10h e perguntou se você continua na banca.",
      ],
      waiting: [
        { text: "Confirmar quinta às 10h", askedAt: ago(5 * HOUR) },
        { text: "Dizer se conduz a etapa de system design", askedAt: ago(5 * HOUR) },
      ],
      why: ["A Priya fez duas perguntas a você."],
      events: [
        {
          title: "Entrevista: etapa de system design",
          start: localTime(daysUntil(4), "10:00"),
          end: localTime(daysUntil(4), "11:30"),
          allDay: false,
          location: "Google Meet (link no e-mail)",
          participants: ["Priya Natarajan", "Candidato da vaga de engenharia"],
          status: "PROPOSED",
          reason: "A Priya propôs quinta às 10h e perguntou se você ainda conduz a etapa.",
        },
      ],
    }),
  );

  const launch = ahead(42 * DAY);
  const sam = conversation({
    other: people.sam,
    count: 9,
    lastAt: ago(7 * HOUR),
    spacing: 6 * HOUR,
    lastFrom: "other",
  });
  add(
    "Data de lançamento",
    sam,
    note("GOOD_TO_KNOW", {
      title: `Lançamento confirmado para ${dayMonth(launch)}`,
      summary: `Design e engenharia fecharam ${dayMonth(launch)}. Nada a fazer da sua parte; o rascunho do press kit chega semana que vem.`,
      messages: sam,
      gists: [
        "Abriu a discussão sobre a data de lançamento.",
        "Você perguntou sobre os riscos.",
        "Engenharia pediu mais uma semana.",
      ],
      keyDates: [{ date: launch, label: "Lançamento" }],
      why: ["Novidade relevante do seu time, sem pedido para você."],
      events: [
        {
          title: "Lançamento do produto",
          start: dateOnly(launch),
          end: dateOnly(launch),
          allDay: true,
          location: null,
          participants: ["Sam Okafor"],
          status: "CONFIRMED",
          reason: "Design e engenharia confirmaram a data de lançamento.",
        },
      ],
    }),
  );

  const leaseNotice = ahead(22 * DAY);
  const harbor = conversation({ other: people.harbor, count: 1, lastAt: ago(2 * DAY + 3 * HOUR) });
  const harborId = add(
    "Renovação do contrato de aluguel",
    harbor,
    note("DEADLINE", {
      title: "Aviso de renovação do aluguel",
      summary:
        "A Harbor precisa de um aviso por escrito até o fim do mês se você não for renovar. Renovando, o aluguel continua em R$ 2.450.",
      due: leaseNotice,
      messages: harbor,
      gists: ["Avisou sobre a renovação e o prazo para responder."],
      keyDates: [{ date: leaseNotice, label: "Prazo do aviso de não renovação" }],
      why: ["Tem um prazo contratual.", "Envolve um valor em dinheiro."],
    }),
  );

  const ndaExpiry = ahead(7 * DAY);
  const lena = conversation({
    other: people.lena,
    count: 1,
    lastAt: ago(28 * HOUR),
    attachments: ["NDA-assinado.pdf"],
  });
  add(
    "NDA assinado",
    lena,
    note("NEEDS_ACTION", {
      title: "NDA assinado pronto para baixar",
      summary:
        "A Lena assinou o NDA por um link de assinatura eletrônica. Salve uma cópia para seus registros antes que o link expire.",
      task: `baixar o PDF até ${dayMonth(ndaExpiry)}`,
      actionKind: "DOWNLOAD",
      due: ndaExpiry,
      messages: lena,
      gists: ["Enviou o NDA assinado e o link para baixar."],
      keyDates: [{ date: ndaExpiry, label: "O link expira" }],
      why: ["Pede que você baixe um arquivo."],
    }),
  );

  const acme = conversation({
    other: people.acme,
    count: 2,
    lastAt: ago(6 * HOUR),
    lastFrom: "other",
  });
  add(
    "Fatura nº 1042",
    acme,
    note("GOOD_TO_KNOW", {
      title: "A fatura nº 1042 foi paga",
      summary:
        "A Acme pagou a fatura de novembro integralmente (R$ 4.800). Do lado deles, o assunto está encerrado.",
      messages: acme,
      gists: ["Você enviou a fatura de novembro.", "Confirmou o pagamento integral."],
      why: ["Atualização sobre um pagamento seu."],
    }),
  );

  const bot = (name: string, email: string): Person => ({ name, email });

  // ─── Edge cases for the UI ────────────────────────────────────────────────

  // A note the user marked "Concluído": not on the board.
  const julia = conversation({ other: people.julia, count: 3, lastAt: ago(3 * DAY) });
  add(
    "Orçamento do evento de fim de ano",
    julia,
    note("NEEDS_REPLY", {
      title: "Aprovar o orçamento do evento de fim de ano",
      summary: "A Júlia pediu sua aprovação para o orçamento do evento.",
      messages: julia,
      gists: ["Enviou o orçamento.", "Você pediu um ajuste.", "Mandou a versão final."],
      why: ["A Júlia pediu sua aprovação."],
      status: "DONE",
      // A resolved note's event still shows in the Agenda (PRD 0002 req. 44).
      events: [
        {
          title: "Evento de fim de ano",
          start: localTime(9, "19:00"),
          end: localTime(9, "23:00"),
          allDay: false,
          location: "Terraço do escritório",
          participants: ["Júlia Prado", "Todo o time"],
          status: "CONFIRMED",
          reason: "O orçamento foi aprovado e a Júlia confirmou a data do evento.",
        },
      ],
    }),
  );

  // Two invalid LLM answers: the gray fallback note (PRD req. 19).
  const rafael = conversation({ other: people.rafael, count: 6, lastAt: ago(9 * HOUR) });
  add(
    "Re: proposta comercial v3",
    rafael,
    {
      category: "GOOD_TO_KNOW",
      llmCategory: "GOOD_TO_KNOW",
      skipReason: null,
      actionKind: null,
      title: "Re: proposta comercial v3",
      summary: "Não foi possível resumir",
      task: null,
      dueDate: null,
      output: null,
      status: "OPEN",
      override: "NONE",
      // A failed analysis counts no time saved (PRD 0002 req. 34).
      threadChars: 0,
      rejectReasons: [],
      events: [],
    },
    "FAILED",
  );

  // Waiting for the LLM: no note yet.
  add(
    "Convite: café com o time de dados",
    conversation({ other: people.sam, count: 1, lastAt: ago(20 * 60_000) }),
    null,
    "PENDING",
  );

  // Every message is the user's: never sent to the LLM (D10).
  add(
    "Lembrete para mim",
    conversation({ other: me, count: 1, lastAt: ago(30 * HOUR), lastFrom: "me" }),
    null,
    "NOT_NEEDED",
  );

  // ─── v2: rejected notes (Stats › Rejeitados, PRD 0002 §4.7) ───────────────

  const webinar = conversation({
    other: bot("Eventos Online", "convites@eventos.example"),
    count: 1,
    lastAt: ago(DAY + 2 * HOUR),
  });
  add(
    "Webinar: produtividade com IA",
    webinar,
    note("GOOD_TO_KNOW", {
      title: "Webinar sobre produtividade com IA na terça",
      summary: "Convite aberto para um webinar gratuito. Não tem relação com o seu trabalho.",
      messages: webinar,
      gists: ["Convidou para o webinar."],
      why: ["Parece uma novidade relevante."],
      status: "REJECTED",
      rejectReasons: ["WRONG_CATEGORY"],
    }),
  );

  const cadastro = conversation({
    other: bot("Banco Exemplo", "avisos@banco.example"),
    count: 1,
    lastAt: ago(3 * DAY + 5 * HOUR),
  });
  add(
    "Atualize seus dados cadastrais",
    cadastro,
    note("NEEDS_ACTION", {
      title: "Atualizar o cadastro no banco",
      summary: "O banco pede que você revise seus dados.",
      task: "preencher o formulário de cadastro",
      actionKind: "FORM",
      messages: cadastro,
      gists: ["Pediu a atualização do cadastro."],
      why: ["Pede que você preencha um formulário."],
      status: "REJECTED",
      rejectReasons: ["WRONG_CATEGORY", "BAD_SUMMARY"],
    }),
  );

  const oferta = conversation({
    other: bot("Loja Online", "ofertas@loja.example"),
    count: 1,
    lastAt: ago(5 * DAY),
  });
  const ofertaEnd = ahead(2 * DAY);
  add(
    "Sua oferta exclusiva termina sexta",
    oferta,
    note("DEADLINE", {
      title: `Oferta exclusiva termina em ${dayMonth(ofertaEnd)}`,
      summary: "A loja oferece 20% de desconto até sexta.",
      due: ofertaEnd,
      messages: oferta,
      gists: ["Anunciou a oferta."],
      keyDates: [{ date: ofertaEnd, label: "Fim da oferta" }],
      why: ["Tem uma data limite."],
      status: "REJECTED",
      rejectReasons: ["OUT_OF_PERIOD"],
    }),
  );

  const parceria = conversation({ other: people.rafael, count: 2, lastAt: ago(12 * DAY) });
  add(
    "Parceria para o 1º semestre",
    parceria,
    note("NEEDS_REPLY", {
      title: "O Rafael quer saber da parceria",
      summary: "O Rafael perguntou algo sobre a parceria.",
      messages: parceria,
      gists: ["Você mandou a proposta.", "Respondeu com perguntas."],
      why: ["O Rafael fez uma pergunta."],
      status: "REJECTED",
      rejectReasons: ["BAD_SUMMARY"],
    }),
  );

  // Before v2: "Não é importante" (no reason). Stats counts it as a rejection (req. 17).
  const pesquisa = conversation({
    other: bot("Pesquisa de Clima", "pesquisa@clima.example"),
    count: 1,
    lastAt: ago(10 * DAY),
  });
  add("Responda a pesquisa de clima", pesquisa, {
    ...note("NEEDS_ACTION", {
      title: "Responder a pesquisa de clima",
      summary: "O RH pede que você responda a pesquisa anual.",
      task: "responder a pesquisa",
      actionKind: "FORM",
      messages: pesquisa,
      gists: ["Mandou o link da pesquisa."],
      why: ["Pede que você preencha um formulário."],
    }),
    category: "SKIPPED",
    skipReason: "OTHER",
    override: "NOT_IMPORTANT",
  });

  // ─── v2: the last month, for Stats' charts ────────────────────────────────
  // Notes already resolved or expired, spread over 8 to 28 days ago, so "Últimos 30 dias"
  // has a bar on most days. Never on the board.

  const history: [number, Exclude<NoteCategory, "SKIPPED">, NoteStatus, string, Person, number][] =
    [
      [8, "GOOD_TO_KNOW", "EXPIRED", "Novo processo de reembolso", people.rh, 2],
      [9, "NEEDS_REPLY", "DONE", "Agenda da reunião trimestral", people.sam, 4],
      [10, "NEEDS_ACTION", "DONE", "Assinar o termo de confidencialidade", people.lena, 2],
      [11, "DEADLINE", "DONE", "Entrega do relatório de novembro", people.marco, 3],
      [13, "GOOD_TO_KNOW", "EXPIRED", "Resultados da pesquisa de satisfação", people.acme, 1],
      [14, "NEEDS_REPLY", "DONE", "Feedback sobre o protótipo", people.dana, 6],
      [15, "NEEDS_ACTION", "DONE", "Enviar o comprovante de endereço", people.harbor, 2],
      [17, "GOOD_TO_KNOW", "EXPIRED", "Mudança no horário do escritório", people.rh, 1],
      [18, "DEADLINE", "DONE", "Renovação do seguro do carro", people.rafael, 2],
      [20, "NEEDS_REPLY", "DONE", "Convite para palestrar no meetup", people.priya, 3],
      [22, "GOOD_TO_KNOW", "EXPIRED", "Novo parceiro de logística", people.julia, 2],
      [24, "NEEDS_ACTION", "DONE", "Baixar o extrato anual", people.acme, 1],
      [25, "NEEDS_REPLY", "DONE", "Aprovação do roadmap de janeiro", people.sam, 8],
      [27, "DEADLINE", "DONE", "Declaração de imposto do 3º tri", people.marco, 4],
    ];
  for (const [daysAgo, category, status, subject, other, count] of history) {
    const lastAt = ago(daysAgo * DAY + 3 * HOUR);
    const messages = conversation({ other, count, lastAt });
    const due = category === "DEADLINE" ? new Date(lastAt.getTime() + 5 * DAY) : undefined;
    add(
      subject,
      messages,
      note(category, {
        title: subject,
        summary: `Resumo de ${subject.toLowerCase()}.`,
        messages,
        gists: [],
        why: ["Exemplo do último mês."],
        task: category === "NEEDS_ACTION" ? subject.toLowerCase() : undefined,
        due,
        keyDates: due ? [{ date: due, label: "Prazo" }] : [],
        status,
      }),
    );
  }

  // ─── Skipped (the design's strip shows newsletters, notifications, receipts, promos) ──

  const skippedThreads: [string, SkipReason, Person][] = [
    [
      "Sua newsletter semanal de produto",
      "NEWSLETTER",
      bot("Product Weekly", "news@productweekly.example"),
    ],
    [
      "As 10 notícias de tecnologia de hoje",
      "NEWSLETTER",
      bot("Tech Diário", "contato@techdiario.example"),
    ],
    [
      "Resumo do mercado — dezembro",
      "NEWSLETTER",
      bot("Mercado Hoje", "editor@mercadohoje.example"),
    ],
    ["Novidades do blog", "NEWSLETTER", bot("Blog Design", "blog@design.example")],
    ["Edição 214: liderança remota", "NEWSLETTER", bot("Gestão em Pauta", "news@gestao.example")],
    ["Novo login na sua conta", "NOTIFICATION", bot("Segurança", "no-reply@contas.example")],
    ["Alguém comentou no seu documento", "NOTIFICATION", bot("Docs", "notifications@docs.example")],
    ["Sua build terminou", "NOTIFICATION", bot("CI", "noreply@ci.example")],
    [
      "Lembrete: reunião em 15 minutos",
      "NOTIFICATION",
      bot("Agenda", "calendar-noreply@agenda.example"),
    ],
    ["Recibo do seu pedido #8812", "RECEIPT", bot("Loja Online", "pedidos@loja.example")],
    ["Recibo de pagamento — assinatura", "RECEIPT", bot("Streaming", "billing@streaming.example")],
    ["Black Friday estendida: 40% off", "PROMOTION", bot("Loja Online", "ofertas@loja.example")],
  ];
  skippedThreads.forEach(([subject, reason, sender], i) => {
    add(
      subject,
      conversation({
        other: sender,
        count: 1,
        lastAt: ago((i + 1) * 5 * HOUR),
        labels: [reason === "PROMOTION" ? "CATEGORY_PROMOTIONS" : "CATEGORY_UPDATES"],
      }),
      skipped(subject, reason),
    );
  });

  // Older newsletters and notifications, for the Ignorados slice over the month.
  for (let i = 0; i < 10; i += 1) {
    const daysAgo = 8 + i * 2;
    const subject = `Boletim semanal nº ${200 + i}`;
    add(
      subject,
      conversation({
        other: bot("Boletim do Setor", "boletim@setor.example"),
        count: 1,
        lastAt: ago(daysAgo * DAY + 9 * HOUR),
        labels: ["CATEGORY_UPDATES"],
      }),
      skipped(subject, i % 2 === 0 ? "NEWSLETTER" : "NOTIFICATION"),
    );
  }

  const extra = extend?.({
    me,
    HOUR,
    DAY,
    ago,
    ahead,
    localTime,
    daysUntil,
    dayMonth,
    conversation,
    note,
    skipped,
    add,
    bot,
  });

  const onBoard = threads.filter(
    (t) => t.note && t.note.category !== "SKIPPED" && t.note.status === "OPEN",
  ).length;

  return {
    threads,
    followUps: extra?.followUps ?? [],
    extraContacts: [{ person: people.carlos, lastEmailAt: ago(45 * DAY), emailsFromUser: 4 }],
    companies: Object.fromEntries(
      [...Object.values(people), ...(extra?.people ?? [])]
        .filter((p): p is Person & { company: string } => "company" in p && !!p.company)
        .map((p) => [p.email, p.company]),
    ),
    customBoard: {
      name: "Mudança de janeiro",
      goal: "Quero acompanhar tudo da mudança de apartamento em janeiro: contrato, transportadora e vistoria.",
      pins: [{ gmailThreadId: harborId, score: 0.92 }, ...(extra?.pins ?? [])],
    },
    dailySummary: {
      periodStart: ago(21 * HOUR),
      text:
        extra?.dailySummary?.(threads) ??
        `O Pinbox leu ${threads.filter((t) => t.messages.at(-1)!.sentAt >= ago(7 * DAY)).length} e-mails novos. ${onBoard} deles importam: duas pessoas esperam sua resposta, dois pedem uma ação que não é responder, dois prazos vencem este mês e algumas novidades valem a pena saber. Newsletters, recibos e notificações ficam em Ignorados.`,
    },
  };
}
