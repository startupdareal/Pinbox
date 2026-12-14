-- CreateEnum
CREATE TYPE "CustomBoardSource" AS ENUM ('MANUAL', 'SUGGESTED');

-- CreateEnum
CREATE TYPE "BoardSuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISMISSED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "LlmCallPurpose" ADD VALUE 'BOARD_SUGGEST';

-- AlterTable
ALTER TABLE "custom_boards" ADD COLUMN     "last_opened_at" TIMESTAMPTZ(3),
ADD COLUMN     "source" "CustomBoardSource" NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "suggestion_id" UUID;

-- CreateTable
CREATE TABLE "board_suggestions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "note_count" INTEGER NOT NULL,
    "status" "BoardSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "shown_at" TIMESTAMPTZ(3),
    "answered_at" TIMESTAMPTZ(3),
    "undone_at" TIMESTAMPTZ(3),
    "board_id" UUID,
    "prompt_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "board_suggestion_notes" (
    "suggestion_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,

    CONSTRAINT "board_suggestion_notes_pkey" PRIMARY KEY ("suggestion_id","thread_id")
);

-- CreateIndex
CREATE INDEX "board_suggestions_user_id_created_at_idx" ON "board_suggestions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "board_suggestions_user_id_shown_at_idx" ON "board_suggestions"("user_id", "shown_at");

-- CreateIndex
CREATE INDEX "board_suggestions_status_shown_at_idx" ON "board_suggestions"("status", "shown_at");

-- CreateIndex
CREATE INDEX "board_suggestion_notes_thread_id_idx" ON "board_suggestion_notes"("thread_id");

-- CreateIndex
CREATE UNIQUE INDEX "custom_boards_suggestion_id_key" ON "custom_boards"("suggestion_id");

-- AddForeignKey
ALTER TABLE "custom_boards" ADD CONSTRAINT "custom_boards_suggestion_id_fkey" FOREIGN KEY ("suggestion_id") REFERENCES "board_suggestions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_suggestions" ADD CONSTRAINT "board_suggestions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_suggestions" ADD CONSTRAINT "board_suggestions_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "custom_boards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_suggestion_notes" ADD CONSTRAINT "board_suggestion_notes_suggestion_id_fkey" FOREIGN KEY ("suggestion_id") REFERENCES "board_suggestions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_suggestion_notes" ADD CONSTRAINT "board_suggestion_notes_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- PRD 0008 req. 14–15 and 38: the limits the app enforces, kept by the database too.
ALTER TABLE "board_suggestions" ADD CONSTRAINT "board_suggestions_limits_check" CHECK (
  "position" BETWEEN 1 AND 3
  AND char_length("name") BETWEEN 1 AND 40
  AND char_length("goal") BETWEEN 10 AND 500
  AND char_length("about") BETWEEN 1 AND 90
  AND "note_count" >= 2
);
