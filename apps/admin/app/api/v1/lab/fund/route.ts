import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err, parseBody } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { formatInr, proPlanLimits, userPlanLimits } from "@/lib/plan-limits";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth) return err("Unauthorized", 401);

  const body = await parseBody<{ amount?: number }>(req);
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return err("amount must be a positive number");

  const wallet = await prisma.virtualWallet.findUnique({ where: { userId: auth.userId } });
  if (!wallet) return err("No virtual wallet. Create one first.", 404);

  const newBalance = Number(wallet.balance) + amount;

  /*
   * The ceiling is the plan's, whatever an admin set it to.
   *
   * It used to be the Finuer score — earn 100 points by posting and
   * interacting, then top up to ₹1 crore — which is a different product from
   * the one the plan page sells. The score still exists and still measures
   * activity; it no longer decides how much paper money someone may hold.
   *
   * This bounds top-ups, not balances already held. A wallet that passed the
   * old score gate and sits above the new cap keeps what it has and simply
   * cannot add to it.
   */
  const { isPro, limits, planLabel } = await userPlanLimits(auth.userId, auth.role);
  if (newBalance > limits.paperBalanceCap) {
    // Both halves name the plan the admin configured, so a renamed or repriced
    // plan cannot leave this message describing one that no longer exists.
    const pro = isPro ? null : await proPlanLimits();
    return err(
      pro
        ? `${planLabel} allows a paper balance up to ${formatInr(limits.paperBalanceCap)}. ` +
          `Upgrade to ${pro.label} for ${formatInr(pro.limits.paperBalanceCap)}.`
        : `${planLabel} allows a paper balance up to ${formatInr(limits.paperBalanceCap)}.`,
      403,
    );
  }

  const updated = await prisma.virtualWallet.update({
    where: { id: wallet.id },
    data: { balance: { increment: amount } },
  });

  return ok({
    added: amount,
    balance: Number(updated.balance),
  });
}
