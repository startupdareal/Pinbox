import "server-only";
import { notFound } from "next/navigation";
import { after } from "next/server";
import type { BoardBuildState, PrismaClient } from "@/generated/prisma/client";
import type { BoardNote } from "@/lib/board";
import { requireUser } from "../auth/session";
import { readWindowStart } from "@/lib/read-window";
import { savedReadWindowDays } from "../analysis/window";
import { getDb } from "../db";
import { loadBoardNotes } from "./board";

// A custom board's page (tasks 9.2–9.3): the board, and its pinned notes the way the main
// board shows them (open, not skipped, newest first).

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type CustomBoardData = {
  id: string;
  name: string;
  goal: string;
  buildState: BoardBuildState;
  pinned: number;
};

export type CustomBoardPageData = {
  board: CustomBoardData;
  notes: BoardNote[];
  timeZone: string;
  tilt: boolean;
  /** ISO time the page was made. */
  now: string;
};

export async function loadCustomBoard(
  db: Pick<PrismaClient, "customBoard">,
  userId: string,
  boardId: string,
): Promise<CustomBoardData | null> {
  const board = await db.customBoard.findFirst({
    where: { id: boardId, userId },
    select: {
      id: true,
      name: true,
      goal: true,
      buildState: true,
      _count: { select: { pins: true } },
    },
  });
  if (!board) return null;
  const { _count, ...rest } = board;
  return { ...rest, pinned: _count.pins };
}

/** Once per hour per board, at most: "Ainda em uso" needs no more (PRD 0008 req. 32, D190). */
export const OPENED_EVERY_MS = 60 * 60_000;

/**
 * The board page was opened (PRD 0008 req. 32): one conditional UPDATE, so a board opened
 * many times an hour is written once. Scoped to the user's own board.
 */
export async function recordBoardOpened(
  db: Pick<PrismaClient, "customBoard">,
  userId: string,
  boardId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { count } = await db.customBoard.updateMany({
    where: {
      id: boardId,
      userId,
      OR: [
        { lastOpenedAt: null },
        { lastOpenedAt: { lt: new Date(now.getTime() - OPENED_EVERY_MS) } },
      ],
    },
    data: { lastOpenedAt: now },
  });
  return count > 0;
}

/** The signed-in user's board with its notes, or the 404 page. */
export async function getCustomBoard(boardId: string): Promise<CustomBoardPageData> {
  const user = await requireUser();
  // Not a UUID: no such board (and no database error).
  if (!/^[0-9a-f-]{36}$/i.test(boardId)) notFound();
  const db = getDb();
  const [board, settings, account] = await Promise.all([
    loadCustomBoard(db, user.id, boardId),
    db.settings.findUnique({
      where: { userId: user.id },
      select: { timeZone: true, tiltNotes: true, showAwaitingReply: true },
    }),
    db.googleAccount.findUnique({ where: { userId: user.id }, select: { email: true } }),
  ]);
  if (!board) notFound();
  // After the response, so the page doesn't wait on it (D213).
  const userId = user.id;
  after(() => recordBoardOpened(getDb(), userId, board.id));
  // Only pins inside the saved reading window (PRD 0002 req. 8; D27 still matches 30 days).
  const now = new Date();
  const windowStart = readWindowStart(now, await savedReadWindowDays(db, user.id));
  // PRD 0005 req. 30: Aguardando post-its are pinned like the others, and hidden with the
  // switch (req. 34).
  const notes =
    board.buildState === "READY"
      ? await loadBoardNotes(
          db,
          user.id,
          board.id,
          windowStart,
          false,
          settings?.showAwaitingReply ?? true,
          { now, accountEmail: account?.email ?? null },
        )
      : [];
  return {
    board,
    notes,
    timeZone: settings?.timeZone ?? DEFAULT_TIME_ZONE,
    tilt: settings?.tiltNotes ?? true,
    now: now.toISOString(),
  };
}
