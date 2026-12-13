-- CreateEnum
CREATE TYPE "FunnelEventName" AS ENUM ('LANDING_VIEW', 'GOOGLE_CLICK', 'CONSENT_DENIED', 'CONSENT_GRANTED', 'AI_CONNECTED', 'FIRST_BOARD_SEEN', 'VIDEO_PLAY', 'VIDEO_COMPLETE');

-- AlterTable
ALTER TABLE "google_accounts" ADD COLUMN     "last_sync_error_at" TIMESTAMPTZ(3),
ADD COLUMN     "status_changed_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "threads" ADD COLUMN     "analyzed_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_seen_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "user_activity_days" (
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,

    CONSTRAINT "user_activity_days_pkey" PRIMARY KEY ("user_id","day")
);

-- CreateTable
CREATE TABLE "funnel_events" (
    "id" UUID NOT NULL,
    "name" "FunnelEventName" NOT NULL,
    "session_id" TEXT,
    "user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funnel_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "google_grants" (
    "id" UUID NOT NULL,
    "sub_hash" TEXT NOT NULL,
    "first_granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "google_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gmail_api_minutes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "minute" TIMESTAMPTZ(3) NOT NULL,
    "calls" INTEGER NOT NULL,
    "errors" INTEGER NOT NULL,
    "units" INTEGER NOT NULL,

    CONSTRAINT "gmail_api_minutes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_activity_days_day_idx" ON "user_activity_days"("day");

-- CreateIndex
CREATE INDEX "funnel_events_name_at_idx" ON "funnel_events"("name", "at");

-- CreateIndex
CREATE INDEX "funnel_events_user_id_idx" ON "funnel_events"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "google_grants_sub_hash_key" ON "google_grants"("sub_hash");

-- CreateIndex
CREATE INDEX "gmail_api_minutes_minute_idx" ON "gmail_api_minutes"("minute");

-- CreateIndex
CREATE UNIQUE INDEX "gmail_api_minutes_user_id_minute_key" ON "gmail_api_minutes"("user_id", "minute");

-- AddForeignKey
ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gmail_api_minutes" ADD CONSTRAINT "gmail_api_minutes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The three server events happen once per user (PRD 0006 req. 6). Prisma has no partial
-- unique index, so it lives here.
CREATE UNIQUE INDEX "funnel_events_once_per_user_key" ON "funnel_events"("user_id", "name")
  WHERE "name" IN ('CONSENT_GRANTED', 'AI_CONNECTED', 'FIRST_BOARD_SEEN') AND "user_id" IS NOT NULL;
