-- A "was" price on plans and top-up packs.
--
-- One number, not a discount percent beside a price: two fields can disagree,
-- and the one printed on the card is the one people act on. The saving is
-- worked out from the pair wherever it is shown, so it can never contradict
-- what is being charged.
--
-- NULL means sold at face value — no strike-through, no badge.
--
-- Run:  npm run db:sale-price

ALTER TABLE finuer_plans   ADD COLUMN IF NOT EXISTS mrp_inr NUMERIC(12, 2);
ALTER TABLE ai_query_packs ADD COLUMN IF NOT EXISTS mrp_inr NUMERIC(12, 2);
