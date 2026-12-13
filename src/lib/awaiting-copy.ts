// The words of an "Aguardando resposta" post-it (PRD 0005 req. 11, 25, 28; D114).
// Pure and browser-safe, like copy.ts.

import type { FollowUpOutcome } from "@/generated/prisma/enums";
import type { AwaitingState } from "./awaiting";
import { calendarDaysSince } from "./business-days";
import { formatDayMonth } from "./format";

export const awaitingCopy = {
  filter: "Aguardando",
  emptyFilter: "Ninguém deve resposta a você. Tudo em dia!",
  nudge: "Cobrar",
  nudgeLabel: (title: string) => `Cobrar resposta: ${title}`,
  resolve: "Não preciso mais da resposta",
  closed: "Encerrado. Movido para Resolvidos.",
  autoReply: (date: string) => `Resposta automática em ${date}`,
  waitingFor: (waitFor: string) => `Aguardando: ${waitFor}`,
  bounced: "Confira o endereço e envie de novo",
  rejectReason: "Eu não esperava resposta",
} as const;

/** The "Cobrar resposta" dialog (req. 27). */
export const nudgeDialogCopy = {
  title: "Cobrar resposta",
  about: "Sobre",
  instructions:
    "Copie o texto, abra a conversa no Gmail e cole na resposta. O Pinbox não envia nada.",
  writing: "Escrevendo a cobrança…",
  failed: "Não foi possível escrever a cobrança agora",
  textLabel: "Texto da cobrança",
  copyAndOpen: "Copiar e abrir no Gmail",
  open: "Abrir no Gmail",
  copyFailed: "Copie o texto acima.",
  offChannel: "Já cobrei por outro canal",
  copied: "Texto copiado. A conversa abriu no Gmail.",
} as const;

/** The tag of an open post-it (req. 11). `since` = max(sentAt, lastNudgeAt). */
export function awaitingTag(state: AwaitingState, since: Date, now: Date, timeZone: string) {
  if (state === "UNDELIVERED") return "Não foi entregue";
  if (state === "WAITING") return "Aguardando";
  const days = calendarDaysSince(since, now, timeZone);
  return `Sem resposta há ${days} ${days === 1 ? "dia" : "dias"}`;
}

/** The tag in Resolvidos (req. 16–18). */
export function resolvedAwaitingTag(outcome: FollowUpOutcome): string {
  if (outcome === "NO_ANSWER") return "Sem resposta";
  if (outcome === "ANSWERED") return "Respondido";
  return "Encerrado por você";
}

/** "Enviado hoje / ontem / em dd/mm"; after a follow-up, "Cobrado …" (req. 25, D114). */
export function sentLine(
  sentAt: Date,
  lastNudgeAt: Date | null,
  now: Date,
  timeZone: string,
): string {
  const nudged = lastNudgeAt !== null && lastNudgeAt > sentAt;
  const at = nudged ? lastNudgeAt : sentAt;
  const verb = nudged ? "Cobrado" : "Enviado";
  const days = calendarDaysSince(at, now, timeZone);
  if (days === 0) return `${verb} hoje`;
  if (days === 1) return `${verb} ontem`;
  return `${verb} em ${formatDayMonth(at, timeZone, now)}`;
}

/** "Para Tomás Ibarra · Northwind"; the address when there is no name. */
export function recipientLine(recipient: {
  name: string | null;
  email: string;
  company: string | null;
}): string {
  const name = recipient.name?.trim() || recipient.email;
  return recipient.company ? `Para ${name} · ${recipient.company}` : `Para ${name}`;
}

/** "3 e-mails na conversa · cobrado 2 vezes (fora do e-mail)" (req. 25). */
export function nudgeCountLine(
  messages: number,
  nudgesInThread: number,
  nudgesOffChannel: number,
): string {
  const size = messages === 1 ? "1 e-mail" : `${messages} e-mails na conversa`;
  const nudges = nudgesInThread + nudgesOffChannel;
  if (nudges === 0) return size;
  const times = nudges === 1 ? "cobrado 1 vez" : `cobrado ${nudges} vezes`;
  return `${size} · ${times}${nudgesOffChannel > 0 ? " (fora do e-mail)" : ""}`;
}

/** "Prazo reiniciado. A gente avisa de novo em N dias úteis." (req. 27). */
export function nudgedOffChannel(days: number): string {
  return `Prazo reiniciado. A gente avisa de novo em ${days} ${days === 1 ? "dia útil" : "dias úteis"}.`;
}

/** The conversation page (req. 31, D118). */
export const conversationAwaitingCopy = {
  asked: "O que você pediu",
  askedOn: (date: string) => `Você pediu em ${date}.`,
} as const;

/**
 * The dashed box's first line (req. 31, D118): "Você enviou em 03/12 · sem resposta há 6
 * dias · cobrado 2 vezes (fora do e-mail)". Bounced: "· não foi entregue".
 */
export function conversationSentLine(
  awaiting: {
    state: AwaitingState | null;
    sentAt: Date;
    nudgesInThread: number;
    nudgesOffChannel: number;
  },
  now: Date,
  timeZone: string,
): string {
  const parts = [`Você enviou em ${formatDayMonth(awaiting.sentAt, timeZone, now)}`];
  if (awaiting.state === "UNDELIVERED") {
    parts.push("não foi entregue");
  } else if (awaiting.state) {
    const days = calendarDaysSince(awaiting.sentAt, now, timeZone);
    if (days > 0) parts.push(`sem resposta há ${days} ${days === 1 ? "dia" : "dias"}`);
    const nudges = awaiting.nudgesInThread + awaiting.nudgesOffChannel;
    if (nudges > 0) {
      const times = nudges === 1 ? "cobrado 1 vez" : `cobrado ${nudges} vezes`;
      parts.push(`${times}${awaiting.nudgesOffChannel > 0 ? " (fora do e-mail)" : ""}`);
    }
  }
  return parts.join(" · ");
}

/**
 * "Por que está no seu quadro" for an open Aguardando post-it (D118): from rules, no AI.
 * The design's third reason needs another thread, so it's left out.
 */
export function awaitingReasons(
  awaiting: { state: AwaitingState | null; autoReplyAt: Date | null },
  followUpDays: number,
  now: Date,
  timeZone: string,
): string[] {
  const reasons = ["Você fez uma pergunta direta e ninguém respondeu"];
  if (awaiting.state === "DUE") {
    reasons.push(
      `Já passou o prazo de espera de ${followUpDays} ${followUpDays === 1 ? "dia útil" : "dias úteis"}`,
    );
  }
  if (awaiting.autoReplyAt) {
    reasons.push(awaitingCopy.autoReply(formatDayMonth(awaiting.autoReplyAt, timeZone, now)));
  }
  if (awaiting.state === "UNDELIVERED") reasons.push("O e-mail não foi entregue");
  return reasons;
}
