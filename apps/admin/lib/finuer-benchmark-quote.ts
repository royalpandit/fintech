import "server-only";
import type { FinuerBenchmark } from "@prisma/client";
import { getYahooQuotes } from "@/lib/yahoo-quote";
import { withFeedCache } from "@/lib/market-rate-limit";

/**
 * What a benchmark index is trading at right now, from the same feed the
 * comparison is computed from.
 *
 * The admin list used to show a name and nothing else, so a benchmark whose
 * ticker resolved to nothing looked identical to one that works — and the first
 * sign of the difference was an empty index column on every basket using it.
 * The live level is the cheapest possible proof that a ticker is real.
 *
 * Shared cache, not per caller: several baskets point at Nifty 50, and the
 * admin list asks for every benchmark at once. A minute is short enough to read
 * as live and long enough that reloading the page does not re-fetch nine
 * indices.
 */
export type BenchmarkQuote = {
  price: number | null;
  changePct: number | null;
};

export async function benchmarkQuotes(
  benchmarks: Pick<FinuerBenchmark, "id" | "symbol" | "exchange">[],
): Promise<Map<number, BenchmarkQuote>> {
  const out = new Map<number, BenchmarkQuote>();

  // A benchmark with no ticker has nothing to quote; it is reported as such by
  // the caller rather than being silently absent here.
  const priced = benchmarks.filter((b) => b.symbol?.trim());
  if (!priced.length) return out;

  // One entry per distinct ticker: two benchmarks on the same index are one
  // request, and the result is mapped back to both.
  const bySymbol = new Map<string, { symbol: string; exchange: string }>();
  for (const b of priced) {
    const symbol = b.symbol!.trim();
    if (!bySymbol.has(symbol.toUpperCase())) {
      bySymbol.set(symbol.toUpperCase(), { symbol, exchange: b.exchange || "NSE" });
    }
  }

  const quotes = await withFeedCache(
    `benchmark-quotes:${[...bySymbol.keys()].sort().join(",")}`,
    60_000,
    5 * 60_000,
    async () => {
      try {
        return await getYahooQuotes(
          [...bySymbol.values()].map((row) => ({
            exchange: row.exchange,
            symboltoken: "",
            tradingSymbol: row.symbol,
          })),
        );
      } catch {
        // The page is still worth rendering without live levels.
        return [];
      }
    },
  );

  const priceBySymbol = new Map<string, BenchmarkQuote>();
  for (const q of quotes) {
    const ltp = Number(q.ltp);
    const pct = Number(q.percentChange);
    priceBySymbol.set(q.tradingSymbol.toUpperCase(), {
      price: Number.isFinite(ltp) && ltp > 0 ? ltp : null,
      changePct: Number.isFinite(pct) ? pct : null,
    });
  }

  for (const b of priced) {
    const hit = priceBySymbol.get(b.symbol!.trim().toUpperCase());
    if (hit) out.set(b.id, hit);
  }
  return out;
}
