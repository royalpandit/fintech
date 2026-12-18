import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { salePrice } from "@/lib/sale-price";

async function main() {
  // Maths first — the thing every surface shares.
  const cases: [number, unknown, string][] = [
    [499, 2499, "80% off"],
    [499, 999, "50% off"],
    [749, 1499, "50% off"],
    [499, null, "no sale"],
    [499, 499, "equal → no sale"],
    [499, 300, "was below price → no sale"],
    [499, "", "blank → no sale"],
    [100, 101, "1% → tiny but real"],
  ];
  console.log("discount maths:");
  for (const [price, mrp, note] of cases) {
    const s = salePrice(price, mrp);
    console.log(`  ₹${String(price).padStart(4)} was ${String(mrp).padStart(5)} → ${s.percentOff == null ? "no badge" : `${s.percentOff}% OFF, saves ₹${s.saves}`}   (${note})`);
  }

  // Then a real sale on the live rows, and put it back.
  const before = await prisma.finuerPlan.findMany({ select: { slug: true, priceInr: true, mrpInr: true } });
  console.log("\nplans before:", before.map((p) => `${p.slug}=₹${p.priceInr}${p.mrpInr ? ` (was ₹${p.mrpInr})` : ""}`).join("  "));

  await prisma.finuerPlan.update({ where: { slug: "pro_monthly" }, data: { mrpInr: 2499 } });
  await prisma.aiQueryPack.update({ where: { slug: "ai-100" }, data: { mrpInr: 599 } });

  const plan = await prisma.finuerPlan.findUniqueOrThrow({ where: { slug: "pro_monthly" }, select: { priceInr: true, mrpInr: true } });
  const pack = await prisma.aiQueryPack.findUniqueOrThrow({ where: { slug: "ai-100" }, select: { priceInr: true, mrpInr: true } });
  const ps = salePrice(Number(plan.priceInr), plan.mrpInr);
  const ks = salePrice(Number(pack.priceInr), pack.mrpInr);
  console.log(`\nwith a sale set:`);
  console.log(`  pro_monthly → ₹${ps.price}, was ₹${ps.was}, ${ps.percentOff}% OFF, saves ₹${ps.saves}`);
  console.log(`  ai-100      → ₹${ks.price}, was ₹${ks.was}, ${ks.percentOff}% OFF, saves ₹${ks.saves}`);
  console.log("\n(left in place so the live pages can be checked — run again with CLEAR=1 to remove)");

  if (process.env.CLEAR === "1") {
    await prisma.finuerPlan.update({ where: { slug: "pro_monthly" }, data: { mrpInr: null } });
    await prisma.aiQueryPack.update({ where: { slug: "ai-100" }, data: { mrpInr: null } });
    console.log("cleared.");
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
