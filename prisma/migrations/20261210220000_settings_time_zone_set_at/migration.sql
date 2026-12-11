-- Task 10.5: null until the time zone is set, from the browser on the first visit or by
-- the user in Settings. Existing rows stay null, so each user's browser sets it once.
ALTER TABLE "settings" ADD COLUMN "time_zone_set_at" TIMESTAMPTZ(3);
