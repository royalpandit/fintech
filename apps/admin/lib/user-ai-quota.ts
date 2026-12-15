import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BASIC_LIMITS, PRO_LIMITS, userPlanLimits } from "@/lib/plan-limits";

/*
 * Both plans are monthly, and both numbers come from the plan table.
 *
 * Basic was 3 for the lifetime of the account — the month filter was applied
 * only to Pro — so a Basic user who asked three questions in their first week
 * never got another one. The plan page says "3/month"; this is now that. Pro was
 * 50 against a published 99.
 */
export const FREE_AI_QUERY_LIMIT = BASIC_LIMITS.aiQueriesPerMonth;
export const PRO_AI_MONTHLY_QUERY_LIMIT = PRO_LIMITS.aiQueriesPerMonth;

export type AiQuotaResult = {
  allowed: boolean;
  /** Replies taken out of this month's plan allowance. */
  used: number;
  limit: number;
  isPro: boolean;
  /** Bought or granted replies still in hand, after this call. */
  credits: number;
  /** True when this reply came out of credits rather than the allowance. */
  fromCredits: boolean;
};

/**
 * Take one reply off the user's allowance, or off their top-up credits.
 *
 * The month's plan allowance is spent first and credits only after it — a user
 * who buys a pack mid-month should not find the pack drained while free replies
 * sat unused. Credits do not expire when the month turns over: they were paid
 * for separately from the subscription.
 *
 * Both halves happen inside the row lock that already guarded the count, so two
 * simultaneous questions cannot spend the same last credit twice.
 */
export async function reserveUserAiQuery(
  userId: number,
  role: UserRole,
  feature: string,
): Promise<AiQuotaResult> {
  const { isPro, limits } = await userPlanLimits(userId, role);
  const limit = limits.aiQueriesPerMonth;
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

    /* Only allowance replies count against the allowance.
     *
     * Every reply is logged, including the ones paid for with credits, so a
     * plain count would read "5 of 3 used" to someone who bought a pack. The
     * credit rows carry source='credit' and are skipped here; they are still in
     * ai_logs for billing and for the usage charts.
     *
     * The same window applies to both plans: a monthly allowance is monthly. */
    const [{ count }] = await tx.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM ai_logs
      WHERE user_id = ${userId}
        AND module = 'user_ai_query'
        AND created_at >= ${monthStart}
        AND COALESCE(input_data ->> 'source', '') <> 'credit'
    `;
    const used = Number(count);

    const pref = await tx.userPreference.findUnique({
      where: { userId },
      select: { aiQueryCredits: true },
    });
    const credits = pref?.aiQueryCredits ?? 0;

    const withinAllowance = used < limit;
    if (!withinAllowance && credits < 1) {
      return { allowed: false, used, limit, isPro, credits, fromCredits: false };
    }

    if (!withinAllowance) {
      // Guarded on the credit count so a concurrent request cannot push this
      // negative: the update only lands while there is something left to spend.
      const spent = await tx.userPreference.updateMany({
        where: { userId, aiQueryCredits: { gt: 0 } },
        data: { aiQueryCredits: { decrement: 1 } },
      });
      if (spent.count === 0) {
        return { allowed: false, used, limit, isPro, credits: 0, fromCredits: false };
      }
    }

    await tx.aiLog.create({
      data: {
        userId,
        module: "user_ai_query",
        // Recorded either way, but a credit reply is marked so the month's
        // allowance count above skips it.
        inputData: withinAllowance ? { feature } : { feature, source: "credit" },
      },
    });

    return {
      allowed: true,
      used: withinAllowance ? used + 1 : used,
      limit,
      isPro,
      credits: withinAllowance ? credits : credits - 1,
      fromCredits: !withinAllowance,
    };
  });
}
