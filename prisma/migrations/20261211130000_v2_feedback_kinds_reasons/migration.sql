-- PRD 0002 req. 53 (task 1.3 of tasks-0002): the new feedback kinds and why a note was
-- rejected. The link to a calendar event comes with the calendar_events table (task 1.4).
ALTER TYPE "FeedbackKind" ADD VALUE 'REJECTED';
ALTER TYPE "FeedbackKind" ADD VALUE 'REOPENED';
ALTER TYPE "FeedbackKind" ADD VALUE 'NOT_AN_EVENT';

CREATE TYPE "RejectReason" AS ENUM ('WRONG_CATEGORY', 'BAD_SUMMARY', 'OUT_OF_PERIOD');

ALTER TABLE "feedback_events" ADD COLUMN "reasons" "RejectReason"[] NOT NULL DEFAULT ARRAY[]::"RejectReason"[];

-- A rejection always has a reason (the dialog's "Enviar" needs one, req. 15); no other kind
-- has any. Compared as text: a new enum value can't be used in the transaction that adds it.
ALTER TABLE "feedback_events" ADD CONSTRAINT "feedback_events_reasons_check" CHECK (
  CASE WHEN "kind"::text = 'REJECTED' THEN cardinality("reasons") >= 1
       ELSE cardinality("reasons") = 0 END
);
