-- CreateEnum
CREATE TYPE "FollowUpOutcome" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED_BY_USER', 'NO_ANSWER', 'BOUNCED', 'REJECTED');

-- AlterEnum
ALTER TYPE "LlmCallPurpose" ADD VALUE 'NUDGE';

-- AlterEnum
ALTER TYPE "NoteCategory" ADD VALUE 'AWAITING_REPLY';

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "is_auto_reply" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_bounce" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "settings" ADD COLUMN     "follow_up_after_business_days" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "show_awaiting_reply" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "note_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,
    "wait_for" TEXT NOT NULL,
    "recipient_name" TEXT,
    "recipient_company" TEXT,
    "recipient_email" TEXT NOT NULL,
    "last_nudge_at" TIMESTAMPTZ(3),
    "nudges_in_thread" INTEGER NOT NULL DEFAULT 0,
    "nudges_off_channel" INTEGER NOT NULL DEFAULT 0,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "auto_reply_at" TIMESTAMPTZ(3),
    "bounced_at" TIMESTAMPTZ(3),
    "outcome" "FollowUpOutcome" NOT NULL DEFAULT 'OPEN',
    "answered_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_nudges" (
    "id" UUID NOT NULL,
    "follow_up_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "off_channel" BOOLEAN NOT NULL,

    CONSTRAINT "follow_up_nudges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "follow_ups_user_id_outcome_due_at_idx" ON "follow_ups"("user_id", "outcome", "due_at");

-- CreateIndex
CREATE INDEX "follow_ups_note_id_idx" ON "follow_ups"("note_id");

-- CreateIndex
CREATE INDEX "follow_up_nudges_follow_up_id_at_idx" ON "follow_up_nudges"("follow_up_id", "at");

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_nudges" ADD CONSTRAINT "follow_up_nudges_follow_up_id_fkey" FOREIGN KEY ("follow_up_id") REFERENCES "follow_ups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- "Avisar para cobrar depois de": 2, 3, 5 or 7 business days (PRD 0005 req. 3, D89).
ALTER TABLE "settings" ADD CONSTRAINT "settings_follow_up_after_business_days_check"
  CHECK ("follow_up_after_business_days" IN (2, 3, 5, 7));
