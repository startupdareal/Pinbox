-- Per-thread contact figures (task 8.1). Existing links take their thread's last
-- message time; the contacts backfill (scripts/backfill-contacts.ts) rebuilds them.
ALTER TABLE "thread_contacts" ADD COLUMN "emails_from_user" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "last_seen_at" TIMESTAMPTZ(3);

UPDATE "thread_contacts" AS tc
SET "last_seen_at" = t."last_message_at"
FROM "threads" AS t
WHERE t."id" = tc."thread_id";

ALTER TABLE "thread_contacts" ALTER COLUMN "last_seen_at" SET NOT NULL;
