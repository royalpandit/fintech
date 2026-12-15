import type { UserRole } from "@prisma/client";
import { getFinuerProStatus } from "@/lib/finuer-pro";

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

/**
 * The limits that apply to one user right now, and which plan they are on.
 *
 * Read off the plan the user actually holds. getFinuerProStatus already
 * resolves and caches that plan row, so this costs no extra query, and when the
 * table is unreachable it hands back the code defaults — a quota that falls
 * back to the smallest allowance is safer than one that fails open.
 */
export async function userPlanLimits(
  userId: number | null | undefined,
  role: UserRole | null | undefined,
): Promise<{ isPro: boolean; limits: PlanLimits; planId: string; planLabel: string }> {
  const status = await getFinuerProStatus(userId, role);
  const plan = status.plan;

  return {
    isPro: status.active,
    limits: {
      communitiesOwned: plan.communitiesOwned,
      aiQueriesPerMonth: plan.aiQueriesPerMonth,
      paperBalanceCap: plan.paperBalanceCap,
      premiumBaskets: plan.unlocksPremiumBaskets,
    },
    planId: status.planId,
    planLabel: plan.label,
  };
}

/** "₹5,00,000" — the form every one of these numbers is quoted in. */
export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}
