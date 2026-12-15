import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err, parseBody } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import {
  getFinuerPlan,
  grantFinuerPro,
  listFinuerPlans,
  revokeFinuerPro,
} from "@/lib/finuer-pro";
import { userPlanLimits } from "@/lib/plan-limits";
import { notify } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * GET — plan catalog + users with active Finuer Pro.
 *
 * With `?userId=` or `?email=` it answers for one member instead: their plan,
 * expiry, AI credit balance and replies used this month. That lookup is what
 * the per-user panel in the admin needs, and it works for Basic users too,
 * who by definition never appear in the Pro list below.
 */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin", "admin"]);
  if (!auth) return err("Forbidden", 403);

  const q = new URL(req.url).searchParams;
  /* A missing param is absent, not zero.
   *
   * `Number(searchParams.get("userId"))` is 0 when the param is not there —
   * `Number(null)` is 0, not NaN — so a plain GET of this route entered the
   * single-user branch looking for user 0 and answered 404 instead of listing
   * the Pro members. */
  const rawId = q.get("userId");
  const lookupId = rawId != null && rawId.trim() !== "" ? Number(rawId) : NaN;
  const hasId = Number.isFinite(lookupId) && lookupId > 0;
  const lookupEmail = q.get("email")?.trim().toLowerCase() || undefined;
  if (hasId || lookupEmail) {
    const user = await prisma.user.findFirst({
      where: hasId ? { id: lookupId } : { email: lookupEmail! },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        status: true,
        userPreference: {
          select: {
            aiQueryCredits: true,
            finuerProPlanId: true,
            finuerProExpiresAt: true,
          },
        },
      },
    });
    if (!user) return err("User not found", 404);

    const { isPro, limits, planLabel } = await userPlanLimits(user.id, user.role);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM ai_logs
      WHERE user_id = ${user.id}
        AND module = 'user_ai_query'
        AND created_at >= ${monthStart}
        AND COALESCE(input_data ->> 'source', '') <> 'credit'
    `;

    return ok({
      member: {
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        status: user.status,
        isPro,
        planId: user.userPreference?.finuerProPlanId ?? null,
        planLabel,
        expiresAt: user.userPreference?.finuerProExpiresAt?.toISOString() ?? null,
        credits: user.userPreference?.aiQueryCredits ?? 0,
        aiLimit: limits.aiQueriesPerMonth,
        aiUsedThisMonth: Number(count),
        communitiesOwned: limits.communitiesOwned,
        paperBalanceCap: limits.paperBalanceCap,
      },
    });
  }

  const now = new Date();
  const [plans, active] = await Promise.all([
    listFinuerPlans({ includeInactive: true }),
    prisma.userPreference.findMany({
      where: { finuerProExpiresAt: { gt: now } },
      select: {
        userId: true,
        finuerProPlanId: true,
        finuerProExpiresAt: true,
        aiQueryCredits: true,
        user: { select: { id: true, fullName: true, email: true, role: true } },
      },
      orderBy: { finuerProExpiresAt: "asc" },
      take: 200,
    }),
  ]);

  const labelBySlug = new Map(plans.map((p) => [p.id, p.label]));

  return ok({
    plans,
    members: active.map((r) => ({
      userId: r.userId,
      fullName: r.user.fullName,
      email: r.user.email,
      role: r.user.role,
      planId: r.finuerProPlanId,
      planLabel: labelBySlug.get(r.finuerProPlanId ?? "") ?? r.finuerProPlanId,
      expiresAt: r.finuerProExpiresAt?.toISOString() ?? null,
      credits: r.aiQueryCredits,
    })),
  });
}

/**
 * POST — grant or revoke Finuer Pro, or adjust a user's AI reply credits.
 *
 * `credits` is the per-user half of plan customisation: an admin can hand out
 * replies as goodwill or fix a botched purchase without touching the plan
 * everyone else is on. `delta` adds (or, negative, takes away); `set` replaces.
 * Either way the balance is floored at zero — a negative balance would read as
 * a debt the quota code has no way to collect.
 */
export async function POST(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin", "admin"]);
  if (!auth) return err("Forbidden", 403);

  const body = await parseBody<{
    action?: "grant" | "revoke" | "credits";
    userId?: number;
    email?: string;
    planId?: string;
    days?: number;
    delta?: number;
    set?: number;
    note?: string;
  }>(req);

  const action = body.action ?? "grant";
  let userId = Number(body.userId);
  if (!Number.isFinite(userId) && body.email) {
    const u = await prisma.user.findUnique({
      where: { email: body.email.trim().toLowerCase() },
      select: { id: true },
    });
    if (!u) return err("User not found", 404);
    userId = u.id;
  }
  if (!Number.isFinite(userId)) return err("userId or email is required");

  if (action === "revoke") {
    await revokeFinuerPro(userId);
    return ok({ revoked: true, userId });
  }

  if (action === "credits") {
    const set = typeof body.set === "number" && Number.isFinite(body.set) ? Math.round(body.set) : null;
    const delta =
      typeof body.delta === "number" && Number.isFinite(body.delta) ? Math.round(body.delta) : null;
    if (set == null && delta == null) return err("Pass either delta or set");
    if (set != null && set < 0) return err("set cannot be negative");

    const credits = await prisma.$transaction(async (tx) => {
      const pref = await tx.userPreference.upsert({
        where: { userId },
        create: { userId, aiQueryCredits: Math.max(0, set ?? delta ?? 0) },
        update: set != null ? { aiQueryCredits: set } : { aiQueryCredits: { increment: delta! } },
        select: { aiQueryCredits: true },
      });
      if (pref.aiQueryCredits < 0) {
        const fixed = await tx.userPreference.update({
          where: { userId },
          data: { aiQueryCredits: 0 },
          select: { aiQueryCredits: true },
        });
        return fixed.aiQueryCredits;
      }
      return pref.aiQueryCredits;
    });

    if ((delta ?? 0) > 0 || (set ?? 0) > 0) {
      await notify({
        userId,
        title: "AI replies added",
        message: `You now have ${credits} AI replies in hand${
          body.note ? ` — ${String(body.note).slice(0, 120)}` : ""
        }.`,
        data: { href: "/user/subscriptions#ai-packs" },
      });
    }

    return ok({ userId, credits });
  }

  const planId = body.planId ?? "pro_monthly";
  const plan = await getFinuerPlan(planId);
  if (!plan?.unlocksPremiumBaskets) {
    return err("planId must be a Pro plan (one that unlocks premium baskets)");
  }

  const days =
    typeof body.days === "number" && body.days > 0
      ? Math.round(body.days)
      : plan.durationDays ?? 30;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const result = await grantFinuerPro({ userId, planId, expiresAt });
  return ok({
    granted: true,
    userId,
    planId: result.planId,
    expiresAt: result.expiresAt.toISOString(),
  });
}
