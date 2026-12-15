-- Per-user access overrides.
--
-- A sparse patch on top of the user's plan: every column is nullable and null
-- means "whatever the plan says". That keeps a repriced plan flowing through to
-- everyone who was never given an exception, while the ones who were keep only
-- the specific thing they were given.
--
-- Run:  npm run db:user-access

CREATE TABLE IF NOT EXISTS user_access_overrides (
  id                   SERIAL PRIMARY KEY,
  user_id              INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  ai_queries_per_month INTEGER,
  communities_owned    INTEGER,
  paper_balance_cap    BIGINT,
  premium_baskets      BOOLEAN,
  note                 VARCHAR(300),
  set_by_admin_id      INTEGER,
  created_at           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
