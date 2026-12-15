import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getFinuerProStatus, listFinuerPlans, type FinuerPlan } from "@/lib/finuer-pro";

/**
 * What each plan actually allows, in one place.
 *
 * The limits were scattered across the code that enforced them — an AI quota in
 * one module, a paper-money cap in another, nothing at all for communities —
 * and they disagreed with the plan page they were meant to implement. A number
 * that appears in a pricing table and in a 403 message has to come from the same
 * constant or they drift, and the one in the 403 is the one that is true.
 *
 * Basic is every signed-in user; Pro is an active Finuer Pro subscription.
 */
export type PlanLimits = {
  /** Communities a user may own. Joining is unlimited on both plans. */
  communitiesOwned: number;
  /** AI agent queries per calendar month, counted from the 1st. */
  aiQueriesPerMonth: number;
  /** Ceiling for paper-trading balance, in rupees. */
  paperBalanceCap: number;
  /** Full holdings and returns on premium baskets. */
  premiumBaskets: boolean;
};

/*
 * The code's numbers are the fallback, not the source.
 *
 * Each plan row now carries its own limits so an admin can change what a plan
 * includes without a deploy. These stay as the answer for a signed-out reader,
 * for a plan row that predates the columns, and for the moment the database is
 * unreachable — a quota that fails open is worse than one that falls back to
 * the smallest allowance.
 */
export const BASIC_LIMITS: PlanLimits = {
  communitiesOwned: 1,
  aiQueriesPerMonth: 3,
  paperBalanceCap: 5_00_000,
  premiumBaskets: false,
};

export const PRO_LIMITS: PlanLimits = {
  communitiesOwned: 5,
  aiQueriesPerMonth: 99,
  paperBalanceCap: 20_00_000,
  premiumBaskets: true,
};

export function limitsFor(isPro: boolean): PlanLimits {
  return isPro ? PRO_LIMITS : BASIC_LIMITS;
}

function limitsOfPlan(plan: FinuerPlan): PlanLimits {
  return {
    communitiesOwned: plan.communitiesOwned,
    aiQueriesPerMonth: plan.aiQueriesPerMonth,
    paperBalanceCap: plan.paperBalanceCap,
    premiumBaskets: plan.unlocksPremiumBaskets,
  };
}

/** Which of a user's limits came from an admin exception rather than their plan. */
export type OverriddenKeys = { [K in keyof PlanLimits]?: true };

export type UserLimits = {
  isPro: boolean;
  limits: PlanLimits;
  planId: string;
  planLabel: string;
  /** The plan's own numbers, before any per-user exception. */
  planLimits: PlanLimits;
  overridden: OverriddenKeys;
};

/**
 * The limits that apply to one user right now.
 *
 * Two layers: the plan they hold, then any per-user exception an admin set on
 * top of it. getFinuerProStatus already resolves and caches the plan row, so
 * the first layer costs no extra query; the second is one lookup by user id,
 * and a user with no exception is the common case.
 *
 * When either table is unreachable this falls back to the plan, and then to the
 * code defaults for the tier — the smallest allowance is the safe answer, not
 * an open gate.
 */
export async function userPlanLimits(
  userId: number | null | undefined,
  role: UserRole | null | undefined,
): Promise<UserLimits> {
  const status = await getFinuerProStatus(userId, role);
  const planLimits = limitsOfPlan(status.plan);
  const base: UserLimits = {
    isPro: status.active,
    limits: planLimits,
    planId: status.planId,
    planLabel: status.plan.label,
    planLimits,
    overridden: {},
  };

  if (!userId) return base;

  let row: {
    aiQueriesPerMonth: number | null;
    communitiesOwned: number | null;
    paperBalanceCap: bigint | null;
    premiumBaskets: boolean | null;
  } | null = null;
  try {
    row = await prisma.userAccessOverride.findUnique({
      where: { userId },
      select: {
        aiQueriesPerMonth: true,
        communitiesOwned: true,
        paperBalanceCap: true,
        premiumBaskets: true,
      },
    });
  } catch {
    // Table not migrated yet — everyone simply follows their plan.
    return base;
  }
  if (!row) return base;

  /* null means "follow the plan", which is why this is a per-field merge and
     not a spread: a row that overrides only the paper cap must leave the other
     three tracking the plan, including after the plan is repriced. */
  const limits = { ...planLimits };
  const overridden: OverriddenKeys = {};
  if (row.aiQueriesPerMonth != null) {
    limits.aiQueriesPerMonth = row.aiQueriesPerMonth;
    overridden.aiQueriesPerMonth = true;
  }
  if (row.communitiesOwned != null) {
    limits.communitiesOwned = row.communitiesOwned;
    overridden.communitiesOwned = true;
  }
  if (row.paperBalanceCap != null) {
    limits.paperBalanceCap = Number(row.paperBalanceCap);
    overridden.paperBalanceCap = true;
  }
  if (row.premiumBaskets != null) {
    limits.premiumBaskets = row.premiumBaskets;
    overridden.premiumBaskets = true;
  }

  return { ...base, limits, overridden };
}

/**
 * What upgrading would actually get you.
 *
 * Every "upgrade to Pro for ₹20 lakh" line used to quote PRO_LIMITS, so an
 * admin who changed the Pro plan changed what Pro gives without changing what
 * the app promises. This reads the plan being sold — the cheapest purchasable
 * one that unlocks premium, which is what the pricing cards lead with — and
 * only falls back to the constants when there is nothing to read.
 */
export async function proPlanLimits(): Promise<{ limits: PlanLimits; label: string }> {
  try {
    const plans = await listFinuerPlans();
    const pro = plans
      .filter((p) => p.isPurchasable && p.unlocksPremiumBaskets)
      .sort((a, b) => a.priceInr - b.priceInr)[0];
    if (pro) return { limits: limitsOfPlan(pro), label: pro.label };
  } catch {
    /* fall through to the constants */
  }
  return { limits: PRO_LIMITS, label: "Finuer Pro" };
}

/**
 * May this viewer see a premium basket in full?
 *
 * Not the same question as "do they have Pro", which is what the gates used to
 * ask. An admin can now hand one account premium access without inventing a
 * paid grant for them, or take it away from an account that is abusing it, and
 * a plan can be configured to include it or not. All three answers arrive here.
 */
export async function userUnlocksPremiumBaskets(
  userId: number | null | undefined,
  role: UserRole | null | undefined,
): Promise<boolean> {
  return (await userPlanLimits(userId, role)).limits.premiumBaskets;
}

/** "₹5,00,000" — the form every one of these numbers is quoted in. */
export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}
