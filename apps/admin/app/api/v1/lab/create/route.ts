import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err } from "@/lib/api-helpers";
import { requireAuth, requireRole } from "@/lib/auth";
import { userPlanLimits } from "@/lib/plan-limits";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth) return err("Unauthorized", 401);
  const userId = auth.userId;

  /* Start at the plan's ceiling.
   *
   * This was a hardcoded ₹5 lakh, which happened to equal the Basic cap until
   * an admin could change that cap. Opening a wallet already above the ceiling
   * would hand the user money they are then told they cannot have, so the
   * starting balance is the ceiling itself. */
  const { limits } = await userPlanLimits(userId, auth.role);

  const wallet = await prisma.virtualWallet.upsert({
    where: { userId },
    update: {},
    create: { userId, balance: limits.paperBalanceCap },
  });

  return ok({ virtual_balance: Number(wallet.balance) });
}
