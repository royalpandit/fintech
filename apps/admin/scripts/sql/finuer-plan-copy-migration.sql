-- Bring the published plan copy in line with the limits the code enforces.
--
-- The rows in finuer_plans were written before any of these limits existed, so
-- the pricing page listed "Markets overview" and "Community feed" while saying
-- nothing about the three numbers that actually differ between the plans —
-- communities you may own, AI queries a month, and the paper-trading ceiling.
-- Every figure here is the one in lib/plan-limits.ts.
--
-- Labels and features only. Prices, durations and entitlement flags are left
-- exactly as they are.
--
-- Run:  npm run db:plan-copy

UPDATE "finuer_plans"
   SET "label" = 'Finuer Basic',
       "features" = ARRAY[
         'Unlimited posts and communities to join',
         '1 community of your own',
         '3 AI agent queries a month',
         'Free Finuer Baskets',
         '₹5 lakh paper-trading balance',
         'Markets, watchlists, stocks and crypto'
       ]
 WHERE "slug" = 'free';

UPDATE "finuer_plans"
   SET "features" = ARRAY[
         'Everything in Finuer Basic',
         'Premium Finuer Baskets — full holdings and returns',
         'Up to 5 communities of your own',
         '99 AI agent queries a month',
         '₹20 lakh paper-trading balance',
         'Pro-only competitions and priority support'
       ]
 WHERE "slug" = 'pro_monthly';

UPDATE "finuer_plans"
   SET "features" = ARRAY[
         'Everything in Pro Monthly',
         '2 months free vs monthly',
         'Premium Finuer Baskets — full holdings and returns',
         'Up to 5 communities, 99 AI queries a month',
         '₹20 lakh paper-trading balance'
       ]
 WHERE "slug" = 'pro_yearly';
