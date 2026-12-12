-- PRD 0002 req. 52-53 (task 1.2 of tasks-0002): how long the conversation and the card
-- were, for the time-saved estimate, and the REJECTED status for "Rejeitar".
-- Counts only: Pinbox still stores no email text. Existing notes start at 0 (D35);
-- scripts/backfill-note-chars.ts (task 1.7) fills in cardChars.
ALTER TYPE "NoteStatus" ADD VALUE 'REJECTED';

ALTER TABLE "notes"
  ADD COLUMN "thread_chars" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "card_chars" INTEGER NOT NULL DEFAULT 0;
