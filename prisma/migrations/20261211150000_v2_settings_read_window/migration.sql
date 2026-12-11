-- PRD 0002 req. 5-9, 56 (task 1.5 of tasks-0002): how many days of email Pinbox reads.
-- 7 for everyone (D28), the same as the D25 constant it replaces.
ALTER TABLE "settings" ADD COLUMN "read_window_days" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "settings" ADD CONSTRAINT "settings_read_window_days_check"
  CHECK ("read_window_days" IN (30, 15, 7, 3, 1));
