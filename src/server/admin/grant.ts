// `pnpm admin:grant <email> <ADMIN|SUPPORT>` and `pnpm admin:grant <email> --remove`
// (PRD 0006 req. 1, D160). Staff are managed from the command line only.

import type { PrismaClient } from "@/generated/prisma/client";
import { StaffRole } from "@/generated/prisma/enums";

type Db = Pick<PrismaClient, "user" | "staffMember">;

export type GrantCommand =
  { kind: "grant"; email: string; role: StaffRole } | { kind: "remove"; email: string };

export const GRANT_USAGE =
  "Uso: pnpm admin:grant <email> <ADMIN|SUPPORT>\n     pnpm admin:grant <email> --remove";

/** Reads the command-line arguments, or returns an error message. */
export function parseGrantArgs(args: readonly string[]): GrantCommand | { error: string } {
  const [email, second, ...rest] = args;
  if (!email || !second || rest.length > 0 || !email.includes("@")) return { error: GRANT_USAGE };
  if (second === "--remove") return { kind: "remove", email };
  const role = second.toUpperCase();
  if (role !== StaffRole.ADMIN && role !== StaffRole.SUPPORT) {
    return { error: `Papel desconhecido: ${second}. Use ADMIN ou SUPPORT.` };
  }
  return { kind: "grant", email, role };
}

export type GrantResult = { ok: true; message: string } | { ok: false; message: string };

/** Runs a parsed command. The email must belong to someone who signed in once. */
export async function runGrant(db: Db, command: GrantCommand): Promise<GrantResult> {
  const user = await db.user.findFirst({
    where: { email: { equals: command.email.trim(), mode: "insensitive" } },
    select: { id: true },
  });
  if (!user) {
    return {
      ok: false,
      message: "Nenhuma conta com esse e-mail. A pessoa precisa entrar no Pinbox uma vez antes.",
    };
  }
  if (command.kind === "remove") {
    const { count } = await db.staffMember.deleteMany({ where: { userId: user.id } });
    return {
      ok: true,
      message: count ? "Acesso de equipe removido." : "Essa conta não era da equipe.",
    };
  }
  const existing = await db.staffMember.findUnique({
    where: { userId: user.id },
    select: { role: true },
  });
  await db.staffMember.upsert({
    where: { userId: user.id },
    create: { userId: user.id, role: command.role, createdBy: "cli" },
    update: { role: command.role },
  });
  const message = !existing
    ? `Acesso de equipe concedido: ${command.role}.`
    : existing.role === command.role
      ? `Já era da equipe como ${command.role}.`
      : `Papel alterado de ${existing.role} para ${command.role}.`;
  return { ok: true, message };
}
