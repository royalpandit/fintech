-- A basket can match its benchmark.
--
-- finuer_performance_status had two values, so "level with the index" and
-- "behind the index" were the same label: a basket at +18.0% against an index at
-- +18.0% was published as Underperforming. The brief calls that NEUTRAL.
--
-- ADD VALUE is not transactional in older Postgres and cannot be undone, but it
-- is additive — nothing reads a value that does not exist yet, and existing rows
-- keep theirs.
--
-- Run:  npm run db:basket-neutral
DO $$ BEGIN
  ALTER TYPE "finuer_performance_status" ADD VALUE IF NOT EXISTS 'neutral';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
