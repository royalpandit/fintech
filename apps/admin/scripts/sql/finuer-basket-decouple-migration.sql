-- Separate the three basket catalogues, and store the day-by-day comparison.
--
-- Market, type and benchmark were one tangle. A benchmark belonged to a market,
-- so a market could not be deleted until its benchmarks were; the basket form
-- filtered benchmarks by the market picked two fields earlier; and all three
-- references were NOT NULL with ON DELETE RESTRICT, so anything a published
-- basket used could never be removed — "Benchmark is used by one or more
-- baskets" with no way forward but editing every basket first.
--
-- After this: a benchmark is simply an index, the three lists are independent,
-- and deleting one unlinks the baskets that used it rather than refusing. A
-- basket is its holdings; these are labels on top of them.
--
-- Run:  npm run db:basket-decouple

-- 1. Benchmarks stop belonging to a market ---------------------------------
ALTER TABLE "finuer_benchmarks" DROP CONSTRAINT IF EXISTS "finuer_benchmarks_market_id_fkey";
-- The per-market uniqueness is a constraint, and Postgres will not let its
-- index be dropped out from under it, so the constraint goes first.
ALTER TABLE "finuer_benchmarks" DROP CONSTRAINT IF EXISTS "finuer_benchmarks_market_id_name_key";
DROP INDEX IF EXISTS "finuer_benchmarks_market_id_name_key";
DROP INDEX IF EXISTS "finuer_benchmarks_market_id_idx";

-- Names were unique per market and are now unique outright, so a collision
-- across two markets has to be settled before the constraint can go on. " (2)"
-- and so on keeps both rows and makes the duplicate obvious in the admin list.
UPDATE "finuer_benchmarks" b
   SET "name" = left(b."name" || ' (' || b."id"::text || ')', 120)
 WHERE EXISTS (
   SELECT 1 FROM "finuer_benchmarks" o
    WHERE lower(o."name") = lower(b."name") AND o."id" < b."id"
 );

ALTER TABLE "finuer_benchmarks" DROP COLUMN IF EXISTS "market_id";

DO $$ BEGIN
  ALTER TABLE "finuer_benchmarks" ADD CONSTRAINT "finuer_benchmarks_name_key" UNIQUE ("name");
EXCEPTION WHEN duplicate_table THEN NULL; WHEN duplicate_object THEN NULL; END $$;

-- 2. A basket survives losing a label --------------------------------------
ALTER TABLE "finuer_baskets" ALTER COLUMN "market_id" DROP NOT NULL;
ALTER TABLE "finuer_baskets" ALTER COLUMN "type_id" DROP NOT NULL;
ALTER TABLE "finuer_baskets" ALTER COLUMN "benchmark_id" DROP NOT NULL;

ALTER TABLE "finuer_baskets" DROP CONSTRAINT IF EXISTS "finuer_baskets_market_id_fkey";
ALTER TABLE "finuer_baskets" DROP CONSTRAINT IF EXISTS "finuer_baskets_type_id_fkey";
ALTER TABLE "finuer_baskets" DROP CONSTRAINT IF EXISTS "finuer_baskets_benchmark_id_fkey";

ALTER TABLE "finuer_baskets"
  ADD CONSTRAINT "finuer_baskets_market_id_fkey"
  FOREIGN KEY ("market_id") REFERENCES "finuer_markets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "finuer_baskets"
  ADD CONSTRAINT "finuer_baskets_type_id_fkey"
  FOREIGN KEY ("type_id") REFERENCES "finuer_basket_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "finuer_baskets"
  ADD CONSTRAINT "finuer_baskets_benchmark_id_fkey"
  FOREIGN KEY ("benchmark_id") REFERENCES "finuer_benchmarks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. The day-by-day series --------------------------------------------------
CREATE TABLE IF NOT EXISTS "finuer_basket_daily_returns" (
  "id"                   SERIAL PRIMARY KEY,
  "basket_id"            INTEGER NOT NULL,
  "date"                 DATE NOT NULL,
  "basket_return_pct"    DECIMAL(9,4),
  "benchmark_return_pct" DECIMAL(9,4),
  "created_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "finuer_basket_daily_returns_basket_id_fkey"
    FOREIGN KEY ("basket_id") REFERENCES "finuer_baskets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "finuer_basket_daily_returns_basket_id_date_key"
  ON "finuer_basket_daily_returns" ("basket_id", "date");
