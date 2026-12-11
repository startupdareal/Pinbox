-- D13 (task 10.3): keep the LLM's own skip reason, so turning a Settings switch off and on
-- again puts each note back where it belongs.
ALTER TABLE "notes" ADD COLUMN "llm_skip_reason" "SkipReason";

-- Backfill. A skipped note still holds the LLM's reason, except one the user marked
-- "Não é importante" (that one says OTHER, which the user chose, not the LLM). A note the
-- LLM skipped that sits on the board without an override can only be there because
-- "Newsletters e promoções" is on, so it was a newsletter or a promotion.
UPDATE "notes"
SET "llm_skip_reason" = CASE
  WHEN "category" = 'SKIPPED' AND "override" <> 'NOT_IMPORTANT' THEN "skip_reason"
  WHEN "category" <> 'SKIPPED' AND "override" = 'NONE' THEN 'NEWSLETTER'::"SkipReason"
  ELSE NULL
END
WHERE "llm_category" = 'SKIPPED';
