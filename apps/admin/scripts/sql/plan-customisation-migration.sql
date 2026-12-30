-- Plan limits, top-up packs and per-user credits.
--
-- What a plan allows lived as constants in lib/plan-limits.ts, so changing a
-- number meant a deploy, and the pricing page could drift from what the code
-- enforced. The limits now travel with the plan row an admin edits.
--
-- The packs table is the answer to "the member ran out mid-month": they buy
-- more rather than wait for the 1st, and what a pack costs and contains is set
-- by an admin rather than compiled in. Those credits do not expire with the
-- month — they were paid for — and are spent only after the month's allowance.
--
-- All additive. Existing rows keep working on the defaults, which are today's
-- hardcoded Basic numbers; the Pro rows are set to their published values
-- below so nothing changes for anyone on the day this runs.
--
-- Run:  npm run db:plan-customisation

ALTER TABLE "finuer_plans"
  ADD COLUMN IF NOT EXISTS "ai_queries_per_month" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "communities_owned"    INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "paper_balance_cap"    BIGINT  NOT NULL DEFAULT 500000;

-- The two Pro rows carry what the plan page already promises.
UPDATE "finuer_plans"
   SET "ai_queries_per_month" = 99,
       "communities_owned"    = 5,
       "paper_balance_cap"    = 2000000
 WHERE "unlocks_premium_baskets" = true;

ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "ai_query_credits" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "ai_query_packs" (
  "id"         SERIAL PRIMARY KEY,
  "slug"       VARCHAR(40) NOT NULL UNIQUE,
  "label"      VARCHAR(120) NOT NULL,
  "tagline"    VARCHAR(200),
  "queries"    INTEGER NOT NULL,
  "price_inr"  DECIMAL(12,2) NOT NULL DEFAULT 0,
  "is_active"  BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ai_query_packs_is_active_sort_order_idx"
  ON "ai_query_packs" ("is_active", "sort_order");

-- Three starter packs, so the buy sheet is not empty on day one. Prices are a
-- starting point for an admin to change, not a recommendation.
--
-- The timestamps are written out rather than left to a column default. The
-- CREATE TABLE above gives them one, but it only runs when the table is absent:
-- a database where Prisma'"'"'s db push created the table first has updated_at NOT
-- NULL with no default, because @updatedAt is enforced in the client. This
-- insert then failed on exactly the databases that needed seeding, which is how
-- the live box came up with an empty buy sheet.
INSERT INTO "ai_query_packs" ("slug", "label", "tagline", "queries", "price_inr", "sort_order", "created_at", "updated_at")
VALUES
  ('ai-25',  '25 AI replies',  'Top up for the rest of the month', 25,  99.00, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ai-100', '100 AI replies', 'Best value for heavy research',   100, 299.00, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ai-300', '300 AI replies', 'For a full quarter of questions', 300, 749.00, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
