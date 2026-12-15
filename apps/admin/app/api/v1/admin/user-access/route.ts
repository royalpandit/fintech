import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err, parseBody } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { userPlanLimits } from "@/lib/plan-limits";

export const dynamic = "force-dynamic";

/**
 * Per-user access: what one account is allowed, where it differs from its plan.
 *
 * The plan editor decides what a product includes; this decides the exceptions.
 * Support hands someone a bigger paper wallet, a reviewer needs premium baskets
 * without a paid grant, an account abusing communities has its allowance cut to
 * zero — all of which previously meant editing the plan everyone else is on.
 *
 * Every field is three-state: a number or boolean sets an override, `null`
 * clears it back to the plan, and leaving it out changes nothing. That is what
 * makes a repriced plan keep flowing through to the fields nobody overrode.
 *
 * Run `npm run db:user-access` once to create the table.
 */

const MAX_AI_QUERIES = 100_000;
const MAX_COMMUNITIES = 1_000;
const MAX_PAPER_BALANCE = 100_00_00_000; // ₹100 crore

type AccessBody = {
  userId?: number | string;
  email?: string;
  aiQueriesPerMonth?: number | string | null;
  communitiesOwned?: number | string | null;
  paperBalanceCap?: number | string | null;
  premiumBaskets?: boolean | null;
  note?: string | null;
  /** Drop every override at once — the user goes back to their plan entirely. */
  clearAll?: boolean;
};

/** undefined = leave alone, null = clear, number = set (clamped). */
function toLimit(v: unknown, max: number): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(Math.round(n), max);
}

async function resolveUserId(body: { userId?: number | string; email?: string }) {
  const id = Number(body.userId);
  if (Number.isFinite(id) && id > 0) return id;
  const email = body.email?.trim().toLowerCase();
  if (!email) return null;
  const u = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return u?.id ?? null;
}

/** Allowance replies this user has spent this calendar month. */
async function usedThisMonth(userId: number): Promise<number> {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM ai_logs
    WHERE user_id = ${userId}
      AND module = 'user_ai_query'
      AND created_at >= ${monthStart}
      AND COALESCE(input_data ->> 'source', '') <> 'credit'
  `;
  return Number(count);
}

async function viewFor(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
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
  if (!user) return null;

  const resolved = await userPlanLimits(user.id, user.role);

  let override = null;
  try {
    override = await prisma.userAccessOverride.findUnique({
      where: { userId: user.id },
      select: {
        aiQueriesPerMonth: true,
        communitiesOwned: true,
        paperBalanceCap: true,
        premiumBaskets: true,
        note: true,
        setByAdminId: true,
        updatedAt: true,
      },
    });
  } catch {
    /* table not migrated — reported as `migrated: false` below */
  }

  const [used, communitiesOwned] = await Promise.all([
    usedThisMonth(user.id),
    prisma.group.count({ where: { createdBy: user.id, deletedAt: null } }),
  ]);

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      status: user.status,
    },
    plan: {
      id: resolved.planId,
      label: resolved.planLabel,
      isPro: resolved.isPro,
      expiresAt: user.userPreference?.finuerProExpiresAt?.toISOString() ?? null,
      limits: resolved.planLimits,
    },
    /** What the user is actually held to right now, plan and override merged. */
    effective: resolved.limits,
    overridden: resolved.overridden,
    override: override
      ? {
          aiQueriesPerMonth: override.aiQueriesPerMonth,
          communitiesOwned: override.communitiesOwned,
          paperBalanceCap: override.paperBalanceCap == null ? null : Number(override.paperBalanceCap),
          premiumBaskets: override.premiumBaskets,
          note: override.note,
          setByAdminId: override.setByAdminId,
          updatedAt: override.updatedAt.toISOString(),
        }
      : null,
    usage: {
      aiUsedThisMonth: used,
      aiQueryCredits: user.userPreference?.aiQueryCredits ?? 0,
      communitiesOwned,
    },
  };
}

/** GET ?email= or ?userId= — one user's plan, overrides and current usage. */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin", "admin"]);
  if (!auth) return err("Forbidden", 403);

  const q = new URL(req.url).searchParams;

  /* No user named: list the accounts that have an exception.
   *
   * Without this an admin has to already know who was given what, which in
   * practice means nobody ever reviews them. */
  if (!q.get("userId") && !q.get("email")) {
    try {
      const rows = await prisma.userAccessOverride.findMany({
        orderBy: { updatedAt: "desc" },
        take: 200,
        select: {
          userId: true,
          aiQueriesPerMonth: true,
          communitiesOwned: true,
          paperBalanceCap: true,
          premiumBaskets: true,
          note: true,
          updatedAt: true,
          user: { select: { fullName: true, email: true, role: true } },
        },
      });
      return ok({
        overrides: rows.map((r) => ({
          userId: r.userId,
          fullName: r.user.fullName,
          email: r.user.email,
          role: r.user.role,
          aiQueriesPerMonth: r.aiQueriesPerMonth,
          communitiesOwned: r.communitiesOwned,
          paperBalanceCap: r.paperBalanceCap == null ? null : Number(r.paperBalanceCap),
          premiumBaskets: r.premiumBaskets,
          note: r.note,
          updatedAt: r.updatedAt.toISOString(),
        })),
        migrated: true,
      });
    } catch {
      return ok({ overrides: [], migrated: false });
    }
  }

  const userId = await resolveUserId({
    userId: q.get("userId") ?? undefined,
    email: q.get("email") ?? undefined,
  });
  if (!userId) return err("User not found", 404);

  const view = await viewFor(userId);
  if (!view) return err("User not found", 404);

  let migrated = true;
  try {
    await prisma.userAccessOverride.count({ where: { userId } });
  } catch {
    migrated = false;
  }

  return ok({ ...view, migrated });
}

/** PUT — set or clear one user's overrides. */
export async function PUT(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin", "admin"]);
  if (!auth) return err("Forbidden", 403);

  const body = await parseBody<AccessBody>(req);
  const userId = await resolveUserId(body);
  if (!userId) return err("userId or email is required", 404);

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!target) return err("User not found", 404);

  // Staff get their access from their role, not from a plan, so an override on
  // a staff account would be written and then never consulted.
  if (target.role === "admin" || target.role === "super_admin") {
    return err("Staff accounts already have full access — an override here would do nothing", 409);
  }

  try {
    if (body.clearAll) {
      await prisma.userAccessOverride.deleteMany({ where: { userId } });
      await prisma.auditLog.create({
        data: {
          actorUserId: auth.userId,
          action: "user_access_cleared",
          module: "plans",
          targetKind: "user",
          targetId: userId,
        },
      });
      const view = await viewFor(userId);
      return ok({ ...view, cleared: true });
    }

    const ai = toLimit(body.aiQueriesPerMonth, MAX_AI_QUERIES);
    const communities = toLimit(body.communitiesOwned, MAX_COMMUNITIES);
    const paper = toLimit(body.paperBalanceCap, MAX_PAPER_BALANCE);
    const premium =
      body.premiumBaskets === undefined
        ? undefined
        : body.premiumBaskets === null
          ? null
          : Boolean(body.premiumBaskets);
    const note =
      body.note === undefined ? undefined : body.note === null ? null : String(body.note).slice(0, 300) || null;

    if (
      ai === undefined &&
      communities === undefined &&
      paper === undefined &&
      premium === undefined &&
      note === undefined
    ) {
      return err("Nothing to change");
    }

    const patch = {
      ...(ai !== undefined ? { aiQueriesPerMonth: ai } : {}),
      ...(communities !== undefined ? { communitiesOwned: communities } : {}),
      ...(paper !== undefined ? { paperBalanceCap: paper } : {}),
      ...(premium !== undefined ? { premiumBaskets: premium } : {}),
      ...(note !== undefined ? { note } : {}),
    };

    const row = await prisma.userAccessOverride.upsert({
      where: { userId },
      create: { userId, ...patch, setByAdminId: auth.userId },
      update: { ...patch, setByAdminId: auth.userId },
      select: {
        aiQueriesPerMonth: true,
        communitiesOwned: true,
        paperBalanceCap: true,
        premiumBaskets: true,
      },
    });

    /* An override row where every field is null is the same as no row, and a
       leftover empty row would make the admin list a user as "overridden" with
       nothing overridden. Tidy it away. */
    const empty =
      row.aiQueriesPerMonth == null &&
      row.communitiesOwned == null &&
      row.paperBalanceCap == null &&
      row.premiumBaskets == null;
    if (empty) await prisma.userAccessOverride.deleteMany({ where: { userId } });

    await prisma.auditLog.create({
      data: {
        actorUserId: auth.userId,
        action: empty ? "user_access_cleared" : "user_access_set",
        module: "plans",
        targetKind: "user",
        targetId: userId,
        payload: patch as Record<string, unknown>,
      },
    });

    const view = await viewFor(userId);
    return ok({ ...view, saved: true });
  } catch {
    return err("Could not save — run `npm run db:user-access` first", 500);
  }
}
