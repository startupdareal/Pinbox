// UI copy shared by several screens, in pt-BR (PRD §1). Wording follows the design canvas.
// Text used by one screen only stays in that screen's component.
//
// Labels for database enums are typed Record<Enum, string>: adding an enum value without
// a label fails the type check. The enums module is plain constants, safe in the browser.

import type {
  ActionKind,
  AiLanguage,
  LlmErrorKind,
  LlmProvider,
  NoteCategory,
  SkipReason,
  SyncFrequency,
} from "@/generated/prisma/enums";
import { formatDueDate } from "./format";

/** "1 e-mail", "2 e-mails". Zero takes the plural, as Brazilian UIs usually write it. */
export function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

// ─── Navigation and shared actions ──────────────────────────────────────────

export const nav = {
  main: "Principal",
  board: "Quadro",
  contacts: "Contatos",
  agenda: "Agenda",
  stats: "Stats for nerds",
  settings: "Configurações",
  myBoards: "Meus quadros",
  createBoard: "Criar quadro personalizado",
  myBoardsHint: "Crie um quadro para um objetivo, como uma mudança ou uma contratação.",
  connectedInbox: "Caixa conectada",
  readOnly: "Somente leitura",
} as const;

export const actions = {
  readSummary: "Ler resumo",
  seeSkipped: "Ver ignorados",
  moreActions: "Mais ações",
  done: "Concluído",
  resolve: "Marcar como resolvido",
  resolveTooltip: "Resolvido",
  reject: "Onde erramos?",
  reopen: "Reabrir",
  notImportant: "Não é importante",
  shouldBeOnBoard: "Deveria estar no quadro",
  undo: "Desfazer",
  close: "Fechar",
  cancel: "Cancelar",
  saved: "Salvo",
  openInGmail: "Ver os e-mails originais no Gmail",
} as const;

// ─── Notes ──────────────────────────────────────────────────────────────────

/** A category's name, e.g. in Settings and on conversation pages. */
export const categoryLabel: Record<NoteCategory, string> = {
  NEEDS_REPLY: "Precisa responder",
  NEEDS_ACTION: "Precisa de ação",
  DEADLINE: "Prazo",
  GOOD_TO_KNOW: "Para saber",
  SKIPPED: "Ignorado",
  AWAITING_REPLY: "Aguardando resposta",
};

/**
 * The four kinds of post-it the AI files incoming email under. "Aguardando resposta"
 * (PRD 0005) is a board post-it too, but it has its own card, filter, Stats tile and
 * switch rules, so it is handled by name where it appears.
 */
export type BoardCategory = Exclude<NoteCategory, "SKIPPED" | "AWAITING_REPLY">;

export const isBoardCategory = (category: NoteCategory): category is BoardCategory =>
  category !== "SKIPPED" && category !== "AWAITING_REPLY";

/** The colour an event or a note takes when its own category has none of its own. */
export const agendaCategory = (category: NoteCategory, llmCategory: NoteCategory): BoardCategory =>
  isBoardCategory(category)
    ? category
    : isBoardCategory(llmCategory)
      ? llmCategory
      : "GOOD_TO_KNOW";
/** A note on the board: the four incoming kinds, or an email waiting for a reply (PRD 0005). */
export type BoardNoteCategory = BoardCategory | "AWAITING_REPLY";

/** "Resolvidos" lists the notes marked done (PRD 0002 req. 13). */
export type BoardFilter = "ALL" | BoardNoteCategory | "RESOLVED";

/** Board filter buttons, in display order (PRD req. 24). */
export const boardFilters: { id: BoardFilter; label: string }[] = [
  { id: "ALL", label: "Todas" },
  { id: "NEEDS_REPLY", label: "Precisa responder" },
  { id: "NEEDS_ACTION", label: "Precisa de ação" },
  { id: "DEADLINE", label: "Prazos" },
  { id: "GOOD_TO_KNOW", label: "Para saber" },
  // PRD 0005 req. 26: after Para saber, hidden when the switch is off.
  { id: "AWAITING_REPLY", label: "Aguardando" },
  { id: "RESOLVED", label: "Resolvidos" },
];

/** "Todas · 8". */
export function filterLabel(label: string, count: number): string {
  return `${label} · ${count}`;
}

/** Needs action subtype shown as the note's tag (D9). */
export const actionKindLabel: Record<ActionKind, string> = {
  FORM: "Formulário",
  DOWNLOAD: "Download",
  SIGN: "Assinar",
  PAY: "Pagar",
  BOOK: "Agendar",
  OTHER: "Precisa de ação",
};

/**
 * The tag at the top of a note: "Prazo 14/12" for deadlines (PRD req. 25), the action
 * subtype for Needs action (D9), otherwise the category.
 */
export function noteTag(note: {
  category: NoteCategory;
  dueDate?: Date | null;
  actionKind?: ActionKind | null;
}): string {
  if (note.category === "DEADLINE" && note.dueDate) return `Prazo ${formatDueDate(note.dueDate)}`;
  if (note.category === "NEEDS_ACTION" && note.actionKind) return actionKindLabel[note.actionKind];
  return categoryLabel[note.category];
}

export const noteCopy = {
  todo: "A fazer:",
  /** Fallback note after two failed LLM answers (PRD req. 19). */
  summaryFailed: "Não foi possível resumir",
} as const;

/** "1 e-mail", "5 e-mails na conversa", as on the design's notes. */
export function threadSize(messages: number): string {
  return messages === 1 ? "1 e-mail" : `${messages} e-mails na conversa`;
}

/**
 * The conversation page's details line (PRD req. 32), as in the design:
 * "5 e-mails · 3 pessoas · 2 a 9 de dez · última mensagem há 2 h".
 */
export function conversationDetails(d: {
  messages: number;
  people: number;
  range: string;
  lastMessage: string;
}): string {
  return [
    plural(d.messages, "e-mail", "e-mails"),
    plural(d.people, "pessoa", "pessoas"),
    d.range,
    `última mensagem ${d.lastMessage}`,
  ].join(" · ");
}

/** "Mostrando 3 de 8 notas". */
export function showingNotes(shown: number, total: number): string {
  return `Mostrando ${shown} de ${plural(total, "nota", "notas")}`;
}

// ─── Skipped ────────────────────────────────────────────────────────────────

/** Chip labels in the skipped strip: "Newsletters · 58". */
export const skipReasonPlural: Record<SkipReason, string> = {
  NEWSLETTER: "Newsletters",
  NOTIFICATION: "Notificações",
  RECEIPT: "Recibos",
  PROMOTION: "Promoções",
  OTHER: "Outros",
};

/** One row in the skipped list. */
export const skipReasonLabel: Record<SkipReason, string> = {
  NEWSLETTER: "Newsletter",
  NOTIFICATION: "Notificação",
  RECEIPT: "Recibo",
  PROMOTION: "Promoção",
  OTHER: "Outro",
};

/** "134 e-mails ficaram fora do quadro". */
export function skippedHeading(count: number): string {
  return count === 1 ? "1 e-mail ficou fora do quadro" : `${count} e-mails ficaram fora do quadro`;
}

// ─── Contacts ───────────────────────────────────────────────────────────────

export type ContactStatus =
  | { kind: "WAITING_ON_YOU" }
  | { kind: "NEEDS_ACTION" }
  | { kind: "DEADLINE"; dueDate: Date }
  | { kind: "AWAITING_REPLY" }
  | { kind: "UP_TO_DATE" }
  | { kind: "OUT_OF_TOUCH" };

/** Contacts status column (PRD req. 38). */
export function contactStatusLabel(status: ContactStatus): string {
  switch (status.kind) {
    case "WAITING_ON_YOU":
      return "Esperando por você";
    case "NEEDS_ACTION":
      return "Precisa de ação";
    case "DEADLINE":
      return `Prazo ${formatDueDate(status.dueDate)}`;
    case "AWAITING_REPLY":
      return "Aguardando resposta";
    case "UP_TO_DATE":
      return "Em dia";
    case "OUT_OF_TOUCH":
      return "Sem contato";
  }
}

// ─── LLM connection ─────────────────────────────────────────────────────────

/** Provider select, in the design's order (PRD req. 56). */
export const llmProviderLabel: Record<LlmProvider, string> = {
  ANTHROPIC: "Anthropic (Claude)",
  OPENAI: "OpenAI",
  GEMINI: "Google (Gemini)",
  AZURE_OPENAI: "Azure OpenAI",
  OLLAMA: "Local (Ollama)",
  OPENAI_COMPATIBLE: "Compatível com OpenAI (URL própria)",
};

/** Status chip (PRD req. 57). "testing" exists only in the browser. */
export const llmStatusLabel = {
  NOT_CONFIGURED: "Não configurado",
  testing: "Testando…",
  CONNECTED: "Conectado",
  ERROR: "Erro",
} as const;

/** Plain reason under the "Erro" chip (PRD req. 58, D8). */
export const llmErrorMessage: Record<LlmErrorKind, string> = {
  AUTH: "A chave de API não foi aceita. Confira se ela está correta e ativa.",
  MODEL_NOT_FOUND: "O modelo não foi encontrado. Confira o nome do modelo.",
  UNREACHABLE: "Não foi possível falar com o servidor. Confira o endereço e se ele está no ar.",
  RATE_LIMITED: "O provedor recusou por excesso de pedidos. Tente de novo em alguns minutos.",
  INVALID_OUTPUT: "O modelo respondeu num formato que o Pinbox não entende. Tente outro modelo.",
  UNKNOWN: "Algo deu errado ao falar com o provedor. Tente de novo.",
};

/** The call ran out of time: the server may be up but slow, e.g. a local model loading. */
export const llmTimeoutMessage =
  "O servidor demorou demais para responder. Um modelo local grande pode levar mais de um minuto para carregar: tente de novo em instantes.";

/** Under "Testando a conexão…" for local providers, whose first answer can be slow. */
export const llmLocalWaitHint = "Modelos locais podem levar mais de um minuto na primeira vez.";

/** Why a server address was refused before any request (URL guard, task 3.5). */
export const llmAddressMessage = {
  INVALID_URL: "Esse endereço não é válido. Use um endereço que comece com http:// ou https://.",
  PRIVATE_ADDRESS:
    "Por segurança, o Pinbox não acessa endereços de redes privadas ou locais. Use um endereço público.",
  UNRESOLVABLE: "Esse endereço não foi encontrado. Confira se ele está escrito corretamente.",
} as const;

/** Missing or invalid fields in the connection form. */
export const llmFieldMessage = {
  model: "Informe o nome do modelo.",
  baseUrl: "Informe o endereço do servidor.",
  deployment: "Informe o nome da implantação (deployment).",
  apiKey: "Informe a chave de API.",
  invalid: "Confira os dados da conexão.",
} as const;

/** Features that use the connection (PRD req. 61). */
export const llmFeatures = [
  "Detectar e-mails importantes",
  "Resumos dos post-its e das conversas",
  "Resumo do dia",
  "Quadros personalizados por objetivo",
] as const;

export const llmFeatureState = { active: "Ativo", waiting: "Aguardando conexão" } as const;

// ─── Settings ───────────────────────────────────────────────────────────────

export const syncFrequencyLabel: Record<SyncFrequency, string> = {
  EVERY_15_MIN: "A cada 15 minutos",
  HOURLY: "A cada hora",
  TWICE_DAILY: "Duas vezes por dia",
};

/** Daily summary times offered in Settings (PRD req. 53). */
export const dailySummaryTimes = ["07:00", "08:00", "09:00", "18:00"] as const;

export const aiLanguageLabel: Record<AiLanguage, string> = {
  PT_BR: "Português (Brasil)",
  EN: "English",
  ES: "Español",
};

// ─── Page titles ────────────────────────────────────────────────────────────

/**
 * Titles used both by client screens and by server pages (metadata, loading states).
 * They live here, not in the "use client" screen files: a server file that imports a
 * value from a client file gets a client reference, not the string, so Next.js drops the
 * <title> and a heading renders empty (found in 10.6).
 */
export const pageTitle = {
  board: "Seu quadro",
  skipped: "Ignorados",
  contacts: "Contatos",
  newBoard: "Novo quadro",
  stats: "Stats for nerds",
  agenda: "Agenda",
} as const;
