-- AlterTable
ALTER TABLE "notes" ADD COLUMN     "covered_until" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "time_saved_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "note_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "new_chars" INTEGER NOT NULL,
    "card_chars" INTEGER NOT NULL,
    "no_time_data" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_saved_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "time_saved_entries_user_id_day_idx" ON "time_saved_entries"("user_id", "day");

-- CreateIndex
CREATE INDEX "time_saved_entries_note_id_idx" ON "time_saved_entries"("note_id");

-- AddForeignKey
ALTER TABLE "time_saved_entries" ADD CONSTRAINT "time_saved_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_saved_entries" ADD CONSTRAINT "time_saved_entries_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
