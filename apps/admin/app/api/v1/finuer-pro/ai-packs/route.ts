import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err, parseBody } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { userPlanLimits } from "@/lib/plan-limits";
import { notify } from "@/lib/notify";

export const dynamic = "force-dynamic";

/*
 * Top-up packs: more AI replies when the month's allowance runs out.
 *
 * GET lists what's on sale and where the caller stands; POST buys one. Prices
 * and sizes are whatever the admin set in /super-admin/plans — nothing here is
 * hardcoded.
 */

type PackView = {
  id: number;
  slug: string;
  label: string;
  tagline: string | null;
  queries: number;
  priceInr: number;
  /** Struck-through "was" price; null when there is no sale. */
  mrpInr: number | null;
  /** Rupees per reply, for the "best value" comparison on the buy sheet. */
  perQuery: number;
};

async function activePacks(): Promise<PackView[]> {
  try {
    const rows = await prisma.aiQueryPack.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { queries: "asc" }],
    });
    return rows.map((p) => {
      const priceInr = Number(p.priceInr);
      return {
        id: p.id,
        slug: p.slug,
        label: p.label,
        tagline: p.tagline,
        queries: p.queries,
        priceInr,
        mrpInr: p.mrpInr == null ? null : Number(p.mrpInr),
        perQuery: p.queries > 0 ? Math.round((priceInr / p.queries) * 100) / 100 : 0,
      };
    });
  } catch {
    // Table not migrated yet — no packs rather than a broken page.
    return [];
  }
}

/** How many allowance replies this user has spent this calendar month. */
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

/** GET — the packs on sale, plus the caller's allowance and credit balance. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  const packs = await activePacks();

  if (!auth) return ok({ packs, balance: null });

  const [{ limits, isPro, planLabel }, used, pref] = await Promise.all([
    userPlanLimits(auth.userId, auth.role),
    usedThisMonth(auth.userId),
    prisma.userPreference.findUnique({
      where: { userId: auth.userId },
      select: { aiQueryCredits: true },
    }),
  ]);

  const credits = pref?.aiQueryCredits ?? 0;
  const remaining = Math.max(0, limits.aiQueriesPerMonth - used);

  return ok({
    packs,
    balance: {
      isPro,
      planLabel,
      limit: limits.aiQueriesPerMonth,
      used,
      remaining,
      credits,
      /** What the user can actually ask right now — allowance plus credits. */
      total: remaining + credits,
    },
  });
}

/**
 * POST — buy a pack.
 *
 * Payments are not wired yet, so this follows the same convention as the rest
 * of the app (see finuer-pro/subscribe): credits are added immediately and a
 * `payments` row is written with `provider: "dev_bypass"`. When Razorpay lands,
 * create the order here and move the credit grant into the webhook.
 *
 * The credit add and the balance read happen in one transaction so two taps on
 * the buy button cannot interleave into a lost grant.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth) return err("Sign in to buy a pack", 401);

  const body = await parseBody<{ slug?: string }>(req);
  const slug = String(body.slug ?? "").trim().toLowerCase();
  if (!slug) return err("slug is required");

  let pack;
  try {
    pack = await prisma.aiQueryPack.findUnique({ where: { slug } });
  } catch {
    return err("Top-up packs aren't available yet", 503);
  }
  if (!pack || !pack.isActive) return err("That pack isn't available", 404);

  const credits = await prisma.$transaction(async (tx) => {
    const pref = await tx.userPreference.upsert({
      where: { userId: auth.userId },
      // A user who never opened Settings has no preferences row yet; the
      // purchase creates one rather than failing.
      create: { userId: auth.userId, aiQueryCredits: pack.queries },
      update: { aiQueryCredits: { increment: pack.queries } },
      select: { aiQueryCredits: true },
    });
    return pref.aiQueryCredits;
  });

  // Receipt. Best-effort: a bookkeeping failure must not cost the user the
  // credits they just bought.
  let paymentId: number | null = null;
  try {
    const payment = await prisma.payment.create({
      data: {
        userId: auth.userId,
        kind: "ai_query_pack",
        amount: pack.priceInr,
        status: "success",
        provider: "dev_bypass",
        referenceKind: "ai_query_pack",
        referenceId: pack.id,
        metadata: {
          packSlug: pack.slug,
          packLabel: pack.label,
          // The size and price as sold: a later reprice must not rewrite this.
          queries: pack.queries,
          priceInr: Number(pack.priceInr),
        },
      },
      select: { id: true },
    });
    paymentId = payment.id;
  } catch (e) {
    console.warn("[ai-packs] receipt write failed: %s", (e as Error).message);
  }

  await notify({
    userId: auth.userId,
    title: "AI replies added",
    message: `${pack.queries} replies added. You now have ${credits} in hand — they don't expire at month end.`,
    data: { href: "/user/subscriptions#ai-packs" },
  });

  return ok({
    purchased: true,
    packSlug: pack.slug,
    packLabel: pack.label,
    queries: pack.queries,
    amount: Number(pack.priceInr),
    credits,
    paymentId,
  });
}
