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

export async function reserveUserAiQuery(userId: number, role: UserRole, feature: string) {
  const { isPro, limits } = await userPlanLimits(userId, role);
  const limit = limits.aiQueriesPerMonth;
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

    const used = await tx.aiLog.count({
      where: {
        userId,
        module: "user_ai_query",
        // The same window for both plans: a monthly allowance is monthly.
        createdAt: { gte: monthStart },
      },
    });

    if (used >= limit) return { allowed: false, used, limit, isPro };

    await tx.aiLog.create({
      data: {
        userId,
        module: "user_ai_query",
        inputData: { feature },
      },
    });

    return { allowed: true, used: used + 1, limit, isPro };
  });
}
