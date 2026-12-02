import "dotenv/config";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { computePerformanceStatus } from "../lib/finuer-basket";

function sslForDb(url: string | undefined) {
  if (!url) return undefined;
  if (url.includes("localhost") || url.includes("127.0.0.1")) return undefined;
  return { rejectUnauthorized: false };
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslForDb(process.env.DATABASE_URL),
});
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const DEFAULT_MARKETS = ["All Markets", "India", "US", "Global"];
const DEFAULT_TYPES = [
  "Small Cap",
  "Mid Cap",
  "Large Cap",
  "Sector",
  "Value",
  "Dividend",
  "Growth",
  "Momentum",
  "Theme",
];

/*
 * Benchmarks, flat and with the ticker the daily comparison is fetched under.
 *
 * They used to be grouped under a market and seeded with no symbol at all,
 * which is two problems: a benchmark belonged to a category of basket, and
 * without a symbol there is nothing to compare a basket against — the index
 * side of every window came back null.
 *
 * Every ticker here was checked against the feed rather than inferred from its
 * name. Nifty Midcap 150 and Smallcap 250 are deliberately absent: Yahoo has no
 * series for either under any ticker tried, and a benchmark that cannot be
 * priced is worse than one that is missing, because it looks chosen.
 */
const DEFAULT_BENCHMARKS: { name: string; symbol: string }[] = [
  { name: "Nifty 50", symbol: "^NSEI" },
  { name: "Nifty Bank", symbol: "^NSEBANK" },
  { name: "Sensex", symbol: "^BSESN" },
  { name: "Nifty Next 50", symbol: "^NSMIDCP" },
  { name: "Nifty Midcap 50", symbol: "^NSEMDCP50" },
  { name: "S&P 500", symbol: "^GSPC" },
  { name: "Nasdaq 100", symbol: "^NDX" },
  { name: "Nasdaq Composite", symbol: "^IXIC" },
  // The index itself is not public on the feed; the iShares tracker is, and is
  // named for what it is so nobody reads it as the index.
  { name: "MSCI World (URTH ETF)", symbol: "URTH" },
];

async function upsertMarket(name: string) {
  return prisma.finuerMarket.upsert({
    where: { name },
    create: { name, status: "active" },
    update: { status: "active" },
  });
}

async function upsertType(name: string) {
  return prisma.finuerBasketType.upsert({
    where: { name },
    create: { name, status: "active" },
    update: { status: "active" },
  });
}

async function main() {
  console.log("Seeding Finuer Basket defaults…");

  const markets: Record<string, number> = {};
  for (const name of DEFAULT_MARKETS) {
    const m = await upsertMarket(name);
    markets[name] = m.id;
    console.log(`  market: ${name}`);
  }

  for (const name of DEFAULT_TYPES) {
    await upsertType(name);
    console.log(`  type: ${name}`);
  }

  for (const bench of DEFAULT_BENCHMARKS) {
    await prisma.finuerBenchmark.upsert({
      where: { name: bench.name },
      // An existing row gets its symbol filled in — the ones seeded before this
      // had none, so they produced no comparison.
      create: { name: bench.name, symbol: bench.symbol, exchange: "NSE" },
      update: { symbol: bench.symbol },
    });
    console.log(`  benchmark: ${bench.name} (${bench.symbol})`);
  }

  const india = markets.India;
  const largeCap = await prisma.finuerBasketType.findUnique({ where: { name: "Large Cap" } });
  const nifty = await prisma.finuerBenchmark.findUnique({ where: { name: "Nifty 50" } });

  if (india && largeCap && nifty) {
    const existing = await prisma.finuerBasket.findFirst({
      where: { basketName: "Finuer India Leaders" },
    });
    if (!existing) {
      const sinceLaunch = 18.5;
      const benchSince = 14.2;
      const created = await prisma.finuerBasket.create({
        data: {
          basketName: "Finuer India Leaders",
          shortDescription: "Large-cap India basket benchmarked against Nifty 50.",
          marketId: india,
          typeId: largeCap.id,
          benchmarkId: nifty.id,
          status: "active",
          visibility: "public",
          rebalanceFrequency: "monthly",
          requiredPlan: "free",
          performance: {
            create: {
              oneMonthReturn: 2.4,
              threeMonthReturn: 5.2,
              sixMonthReturn: 8.1,
              oneYearReturn: 15.6,
              threeYearReturn: 42.3,
              fiveYearReturn: 68.9,
              sinceLaunchReturn: sinceLaunch,
              benchmarkOneMonth: 1.8,
              benchmarkThreeMonth: 4.2,
              benchmarkSixMonth: 6.5,
              benchmarkOneYear: 12.4,
              benchmarkThreeYear: 36.1,
              benchmarkFiveYear: 58.2,
              benchmarkSinceLaunch: benchSince,
              performanceStatus: computePerformanceStatus(sinceLaunch, benchSince),
            },
          },
        },
      });
      console.log("  sample basket: Finuer India Leaders");
      await seedStocks(created.id);
    } else {
      await seedStocks(existing.id);
    }
  }

  console.log("Finuer Basket seed complete.");
}

async function seedStocks(basketId: number) {
  const samples = [
    { symbol: "RELIANCE", stockName: "Reliance Industries", weightPct: 22, cmp: 1425 },
    { symbol: "HDFCBANK", stockName: "HDFC Bank", weightPct: 18, cmp: 1680 },
    { symbol: "INFY", stockName: "Infosys", weightPct: 15, cmp: 1580 },
    { symbol: "TCS", stockName: "Tata Consultancy Services", weightPct: 15, cmp: 3850 },
    { symbol: "ICICIBANK", stockName: "ICICI Bank", weightPct: 12, cmp: 1120 },
    { symbol: "ITC", stockName: "ITC Ltd", weightPct: 10, cmp: 465 },
    { symbol: "LT", stockName: "Larsen & Toubro", weightPct: 8, cmp: 3580 },
  ];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const exists = await prisma.finuerBasketStock.findFirst({
      where: { basketId, symbol: s.symbol, deletedAt: null },
    });
    if (!exists) {
      await prisma.finuerBasketStock.create({
        data: { basketId, ...s, exchange: "NSE", sortOrder: i },
      });
      console.log(`  stock: ${s.symbol}`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
