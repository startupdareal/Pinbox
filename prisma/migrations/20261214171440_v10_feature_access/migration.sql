-- CreateEnum
CREATE TYPE "Feature" AS ENUM ('FOLLOW_UP_NUDGE', 'BOARD_SUGGESTIONS');

-- AlterEnum
ALTER TYPE "AdminAction" ADD VALUE 'SET_FEATURE';

-- AlterEnum
ALTER TYPE "FunnelEventName" ADD VALUE 'UPGRADE_CLICK';

-- AlterTable
ALTER TABLE "admin_access_logs" ADD COLUMN     "detail" TEXT;

-- CreateTable
CREATE TABLE "user_features" (
    "user_id" UUID NOT NULL,
    "feature" "Feature" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "changed_by_staff_id" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_features_pkey" PRIMARY KEY ("user_id","feature")
);

-- AddForeignKey
ALTER TABLE "user_features" ADD CONSTRAINT "user_features_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
