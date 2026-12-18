import type { FinuerBasketStock, FinuerBenchmark } from "@prisma/client";
import { getYahooCandles } from "@/lib/yahoo-quote";
import type { Candle } from "@/lib/angelone-types";
import { computePerformanceStatus, toNumber } from "@/lib/finuer-basket";
import { lastSettledIstSessionDay } from "@/lib/nse-market-time";
import { prisma } from "@/lib/prisma";

type StockRow = Pick<
  FinuerBasketStock,
  "symbol" | "stockName" | "exchange" | "weightPct" | "cmp" | "entryPrice"
>;

const PERIOD_DAYS = {
  oneMonth: 30,
  threeMonth: 90,
  sixMonth: 180,
  oneYear: 365,
  threeYear: 365 * 3,
  fiveYear: 365 * 5,
} as const;

const BENCHMARK_INDEX: Record<string, { symbol: string; exchange: string }> = {
  "nifty 50":   { symbol: "NIFTY",     exchange: "IDX_I" },
  "nifty50":    { symbol: "NIFTY",     exchange: "IDX_I" },
  "nifty bank": { symbol: "BANKNIFTY", exchange: "IDX_I" },
  "bank nifty": { symbol: "BANKNIFTY", exchange: "IDX_I" },
  "sensex":     { symbol: "SENSEX",    exchange: "IDX_I" },
};

function round4(n: number | null): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  return Math.round(n * 10000) / 10000;
}

export function validateBasketWeights(weights: (number | null | undefined)[]): void {
  const sum = weights.reduce((acc, w) => acc + (w ?? 0), 0);
  if (Math.abs(sum - 100) > 0.01) {
    throw new Error(`Stock weights must sum to exactly 100% (currently ${sum.toFixed(2)}%)`);
  }
}

/** Every window we report, longest first. */
type Window = keyof typeof PERIOD_DAYS;
const WINDOWS: Window[] = ["fiveYear", "threeYear", "oneYear", "sixMonth", "threeMonth", "oneMonth"];
const LONGEST_DAYS = PERIOD_DAYS.fiveYear;

/** One instrument's market data: the current price and a single long history. */
type Series = { current: number | null; candles: Candle[] };

/**
 * One instrument's data in a single request: a daily series long enough to
 * cover every window we report, and the current price.
 *
 * Both come from the one series. Yahoo's final daily bar is the live session
 * once trading opens and its close tracks the quote exactly, so asking for a
 * price separately would be a second call for a number already in hand.
 *
 * Prices came from the broker before, which is why a basket sat frozen at
 * whatever CMP was last written to the database: an expired token failed both
 * the quote and the history, and the catch below falls back to the stored
 * price with no candles — no candles meaning every window reports "—".
 * Yahoo needs no credentials and cannot expire out from under the page.
 */
async function loadSeries(
  symbol: string,
  exchange: string,
  storedPrice: number | null,
): Promise<Series> {
  try {
    const candles = await getYahooCandles({
      tradingSymbol: symbol,
      exchange,
      interval: "ONE_DAY",
      days: LONGEST_DAYS + 5,
    });
    if (!candles.length) return { current: storedPrice, candles: [] };

    const lastClose = Number(candles[candles.length - 1]!.close);
    return {
      current: Number.isFinite(lastClose) && lastClose > 0 ? lastClose : storedPrice,
      candles,
    };
  } catch {
    return { current: storedPrice, candles: [] };
  }
}

/**
 * The close `daysAgo` days back, read out of an already-loaded series.
 *
 * Returns null when the series does not actually reach that far. A feed can
 * silently return a shorter history than requested, and the old
 * code took `candles.find(c => date >= target)` — which the OLDEST bar always
 * satisfies once the series starts after the target. A 5Y window would quietly
 * use a three-month-old price and publish it as a five-year return. A wrong
 * number carrying a window label is worse than "—".
 */
function priceFromSeries(candles: Candle[], daysAgo: number): number | null {
  if (!candles.length) return null;

  const target = new Date();
  target.setDate(target.getDate() - daysAgo);

  // A week of slack absorbs weekends and holidays at the boundary.
  const BOUNDARY_SLACK_MS = 7 * 24 * 60 * 60 * 1000;
  if (new Date(candles[0].timestamp).getTime() > target.getTime() + BOUNDARY_SLACK_MS) {
    return null;
  }

  const row = candles.find((c) => new Date(c.timestamp) >= target);
  const close = Number(row?.close);
  return Number.isFinite(close) && close > 0 ? close : null;
}

type WindowReturns = Partial<Record<Window | "since_launch", number | null>>;

/**
 * Weighted return for every window, from one fetch per holding, plus the live
 * price each holding resolved to.
 *
 * The prices come back with the returns so the caller can refresh stored CMP
 * from them. Otherwise the CMP refresh loop calls the resolver again per
 * holding — and now that the resolver pulls a five-year candle series, that
 * would be a second full history download per stock for a number we already
 * have in hand.
 */
export type LoadedHolding = { stock: StockRow; weight: number; series: Series };

async function basketReturns(
  stocks: StockRow[],
): Promise<{
  returns: WindowReturns;
  prices: Map<string, number>;
  series: Candle[];
  loaded: LoadedHolding[];
}> {
  const weighted = stocks.filter((s) => (toNumber(s.weightPct) ?? 0) > 0);
  const out: WindowReturns = {};
  const prices = new Map<string, number>();
  if (!weighted.length) return { returns: out, prices, series: [], loaded: [] };

  // Sequential: one upstream, one request per holding, and a basket is small.
  const loaded: LoadedHolding[] = [];
  for (const stock of weighted) {
    const stored = toNumber(stock.entryPrice) ?? toNumber(stock.cmp);
    loaded.push({
      stock,
      weight: toNumber(stock.weightPct) ?? 0,
      series: await loadSeries(stock.symbol, stock.exchange, stored),
    });
  }

  const accumulate = (baseFor: (row: (typeof loaded)[number]) => number | null): number | null => {
    let acc = 0;
    let totalWeight = 0;
    for (const row of loaded) {
      const current = row.series.current;
      const base = baseFor(row);
      if (current == null || base == null || base <= 0) continue;
      acc += (row.weight / 100) * (((current - base) / base) * 100);
      totalWeight += row.weight;
    }
    return totalWeight > 0 ? round4(acc) : null;
  };

  for (const w of WINDOWS) {
    out[w] = accumulate((row) => priceFromSeries(row.series.candles, PERIOD_DAYS[w]));
  }

  // Since launch measures from the recorded entry price — that is what it means.
  out.since_launch = accumulate(
    (row) => toNumber(row.stock.entryPrice) ?? toNumber(row.stock.cmp),
  );

  for (const row of loaded) {
    if (row.series.current != null) prices.set(row.stock.symbol.toUpperCase(), row.series.current);
  }

  /*
   * A synthetic daily series for the basket as a whole, used only for beta.
   *
   * Each day's value is the weighted sum of the holdings' closes on that date.
   * Days where any holding has no bar are dropped rather than carried forward:
   * a stale close would show as a 0% move for that stock and drag the measured
   * volatility down, understating beta.
   */
  const byDay = new Map<string, { total: number; weight: number }>();
  for (const row of loaded) {
    for (const c of row.series.candles) {
      const d = c.timestamp.slice(0, 10);
      const close = Number(c.close);
      if (!Number.isFinite(close) || close <= 0) continue;
      const cell = byDay.get(d) ?? { total: 0, weight: 0 };
      cell.total += (row.weight / 100) * close;
      cell.weight += row.weight;
      byDay.set(d, cell);
    }
  }
  const fullWeight = loaded.reduce((t, r) => t + r.weight, 0);
  const series: Candle[] = [...byDay.entries()]
    .filter(([, v]) => Math.abs(v.weight - fullWeight) < 0.01)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, v]) => ({
      timestamp: d,
      open: v.total,
      high: v.total,
      low: v.total,
      close: v.total,
      volume: 0,
    }));

  return { returns: out, prices, series, loaded };
}

/** A holding's first session in the basket, and the close it started from. */
type Baseline = { day: string; price: number };

const isoDay = (d: Date) =>
  d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * The close a holding is measured from: its first session in this basket.
 *
 * Not the oldest bar in the series — that is five years of history the basket
 * never held — and not a hand-entered entry price, which most baskets do not
 * have. A stock added to the basket later starts from the day it was added,
 * because the basket did not own it before that and must not claim its move.
 */
function baselineFor(candles: Candle[], startDay: string): Baseline | null {
  for (const c of candles) {
    const day = c.timestamp.slice(0, 10);
    if (day < startDay) continue;
    const close = Number(c.close);
    if (Number.isFinite(close) && close > 0) return { day, price: close };
  }
  return null;
}

export type DailyComparisonRow = {
  day: string;
  basketReturnPct: number | null;
  benchmarkReturnPct: number | null;
};

/**
 * The basket against its index, one row per session since the basket was
 * created.
 *
 * This is the comparison a subscriber could actually have acted on: the window
 * returns next door say how the last year went, including months before the
 * basket existed. Here both sides start on the basket's creation date, so the
 * two numbers on any row are over the same span by construction.
 *
 * A holding missing a bar that day — suspended, halted, or simply not yet
 * added — is left out of that day and the remaining weights are renormalised,
 * rather than carried forward at a stale close. Carrying forward reads as a 0%
 * move for that stock and quietly drags the whole basket toward flat.
 *
 * Only settled sessions are admitted. The feed's last daily bar is the live
 * session while the market is open, so a recalculation at 11am would otherwise
 * write an intraday figure as that day's return and the next run would
 * overwrite it with a different one. The scheduled job runs after the close and
 * is unaffected; this is what keeps a manual recalculation honest too — and it
 * caps both series at the same date, so an Indian basket is never compared
 * against a foreign index's half-finished day.
 */
export function buildDailyComparison(
  loaded: LoadedHolding[],
  benchSeries: Candle[],
  createdAt: Date,
  stockStartDays: Map<string, string>,
): { rows: DailyComparisonRow[]; baselines: Map<string, Baseline> } {
  const startDay = isoDay(createdAt);
  const cutoffDay = lastSettledIstSessionDay();
  const baselines = new Map<string, Baseline>();

  for (const row of loaded) {
    const key = row.stock.symbol.toUpperCase();
    // The later of the basket's start and the holding's own.
    const holdingStart = stockStartDays.get(key) ?? startDay;
    const from = holdingStart > startDay ? holdingStart : startDay;
    const base = baselineFor(row.series.candles, from);
    if (base) baselines.set(key, base);
  }

  const benchBase = baselineFor(benchSeries, startDay);
  const benchByDay = new Map(
    benchSeries.map((c) => [c.timestamp.slice(0, 10), Number(c.close)]),
  );

  // Every session either side has a bar for, from the basket's start onward.
  const days = new Set<string>();
  for (const row of loaded) {
    for (const c of row.series.candles) {
      const day = c.timestamp.slice(0, 10);
      if (day >= startDay && day <= cutoffDay) days.add(day);
    }
  }
  for (const day of benchByDay.keys()) {
    if (day >= startDay && day <= cutoffDay) days.add(day);
  }

  const closesByDay = loaded.map((row) => ({
    key: row.stock.symbol.toUpperCase(),
    weight: row.weight,
    byDay: new Map(
      row.series.candles.map((c) => [c.timestamp.slice(0, 10), Number(c.close)]),
    ),
  }));

  const rows: DailyComparisonRow[] = [];
  for (const day of [...days].sort()) {
    let acc = 0;
    let presentWeight = 0;
    for (const holding of closesByDay) {
      const base = baselines.get(holding.key);
      if (!base || base.day > day) continue;
      const close = holding.byDay.get(day);
      if (close == null || !Number.isFinite(close) || close <= 0) continue;
      acc += holding.weight * ((close - base.price) / base.price) * 100;
      presentWeight += holding.weight;
    }

    const benchClose = benchByDay.get(day);
    const benchmarkReturnPct =
      benchBase && benchClose != null && Number.isFinite(benchClose) && benchClose > 0
        ? round4(((benchClose - benchBase.price) / benchBase.price) * 100)
        : null;

    const basketReturnPct = presentWeight > 0 ? round4(acc / presentWeight) : null;
    if (basketReturnPct == null && benchmarkReturnPct == null) continue;
    rows.push({ day, basketReturnPct, benchmarkReturnPct });
  }

  return { rows, baselines };
}

/** Benchmark index return for every window, from one fetch. */
/**
 * Beta: how much the basket moves for a given move in the index.
 *
 * beta = cov(basket, benchmark) / var(benchmark), over aligned daily returns.
 *
 * beta 1.0  → moves with the index
 * beta 1.5  → amplifies it by half again (more risk taken)
 * beta 0.6  → damped
 *
 * This is what turns "we beat the index by X" into "we beat what our risk level
 * predicted by X". Both series are already in hand from the sweep, so the only
 * cost is arithmetic.
 *
 * Series are aligned by date, not by index — a holding suspended for a session
 * has one fewer bar than the index, and zipping positionally would silently
 * pair each day with the wrong one from there on.
 */
function computeBeta(basket: Candle[], bench: Candle[]): number | null {
  if (basket.length < 30 || bench.length < 30) return null;

  const day = (c: Candle) => c.timestamp.slice(0, 10);
  const benchByDay = new Map(bench.map((c) => [day(c), Number(c.close)]));

  const pairs: { a: number; b: number }[] = [];
  for (let i = 1; i < basket.length; i++) {
    const prevB = benchByDay.get(day(basket[i - 1]));
    const currB = benchByDay.get(day(basket[i]));
    const prevA = Number(basket[i - 1].close);
    const currA = Number(basket[i].close);
    if (!prevB || !currB || !prevA || !currA) continue;
    pairs.push({ a: (currA - prevA) / prevA, b: (currB - prevB) / prevB });
  }

  // Too few overlapping sessions for the number to mean anything.
  if (pairs.length < 30) return null;

  const meanA = pairs.reduce((t, p) => t + p.a, 0) / pairs.length;
  const meanB = pairs.reduce((t, p) => t + p.b, 0) / pairs.length;
  let cov = 0;
  let varB = 0;
  for (const p of pairs) {
    cov += (p.a - meanA) * (p.b - meanB);
    varB += (p.b - meanB) ** 2;
  }
  if (varB === 0) return null;
  return cov / varB;
}

async function benchmarkReturns(
  benchmark: FinuerBenchmark,
): Promise<{ returns: WindowReturns; series: Candle[] }> {
  const out: WindowReturns = {};

  /*
   * Resolve the index. The known-index mapping wins when the name matches,
   * since a benchmark saved with a blank symbol still has a name.
   */
  const mapped = BENCHMARK_INDEX[benchmark.name.toLowerCase()];
  const exch = mapped?.exchange ?? benchmark.exchange ?? "NSE";
  const sym = benchmark.symbol?.trim() || mapped?.symbol;

  try {
    if (!sym) return { returns: out, series: [] };

    const candles = await getYahooCandles({
      tradingSymbol: sym,
      exchange: exch,
      interval: "ONE_DAY",
      days: LONGEST_DAYS + 5,
    });
    if (!candles.length) return { returns: out, series: [] };

    const lastClose = Number(candles[candles.length - 1]!.close);
    const current = Number.isFinite(lastClose) && lastClose > 0 ? lastClose : null;
    if (current == null) return { returns: out, series: candles };

    for (const w of WINDOWS) {
      const base = priceFromSeries(candles, PERIOD_DAYS[w]);
      out[w] = base == null ? null : round4(((current - base) / base) * 100);
    }

    // The index has no "launch" of its own; measure it over the longest window
    // the data supports so the since-launch comparison has something to sit
    // against rather than defaulting the basket to "underperforming".
    const longest = WINDOWS.find((w) => out[w] != null);
    out.since_launch = longest ? out[longest] : null;

    return { returns: out, series: candles };
  } catch {
    return { returns: out, series: [] };
  }
}


/**
 * A window's return, measured inside the basket's own life.
 *
 * The windows used to be computed from the holdings' price history, which
 * reaches back years before the basket existed: a basket three months old
 * published a five-year return, and that number belonged to the stocks, not to
 * anything Finuer had picked. A new basket has no track record, and saying so
 * is the honest answer — so a window is null until the basket has actually run
 * that long.
 *
 * Both points come from the since-inception series, so the window return is the
 * growth between them: (1 + now) / (1 + then) - 1.
 */
function windowFromSeries(
  rows: DailyComparisonRow[],
  days: number,
  pick: (row: DailyComparisonRow) => number | null,
): number | null {
  const points = rows.filter((r) => pick(r) != null);
  if (points.length < 2) return null;

  const latest = points[points.length - 1]!;
  const target = new Date(`${latest.day}T00:00:00.000Z`);
  target.setUTCDate(target.getUTCDate() - days);
  const targetDay = target.toISOString().slice(0, 10);

  /*
   * A week of slack at the boundary, in the direction that helps.
   *
   * A basket created on 3 September has 89 days of history when its 90-day
   * window wants one that starts on the 2nd, and refusing on a one-day miss
   * publishes nothing for a basket that has plainly run the quarter. So the
   * series may start up to a week AFTER the target — subtracting the week
   * instead, as this first did, rejected every window the basket had only just
   * grown into, which is how a three-month-old basket reported no 3M at all.
   */
  const slack = new Date(`${targetDay}T00:00:00.000Z`);
  slack.setUTCDate(slack.getUTCDate() + 7);
  if (points[0]!.day > slack.toISOString().slice(0, 10)) return null;

  const base = points.find((r) => r.day >= targetDay) ?? points[0]!;
  const from = pick(base)!;
  const to = pick(latest)!;
  return round4(((1 + to / 100) / (1 + from / 100) - 1) * 100);
}

export async function recalculateBasketPerformance(basketId: number) {
  const basket = await prisma.finuerBasket.findUnique({
    where: { id: basketId },
    include: {
      benchmark: true,
      stocks: { where: { deletedAt: null } },
    },
  });
  if (!basket) throw new Error("Basket not found");

  const stocks = basket.stocks;
  if (!stocks.length) {
    throw new Error("Add stocks before calculating performance");
  }

  validateBasketWeights(stocks.map((s) => toNumber(s.weightPct)));

  // One pass per side, not one per window: every window is derived from the
  // same series, so they cannot disagree with each other.
  const { returns: b, prices, series: basketSeries, loaded } = await basketReturns(stocks);
  // No benchmark is a normal state now that the catalogues are independent:
  // deleting one unlinks its baskets. The basket's own returns still compute;
  // only the comparison is missing, and it says so by being null.
  const { returns: bm, series: benchSeries } = basket.benchmark
    ? await benchmarkReturns(basket.benchmark)
    : { returns: {} as WindowReturns, series: [] as Candle[] };

  /*
   * The day-by-day comparison, from the basket's creation date.
   *
   * Written before the window returns because since-launch is read back out of
   * it: measured from the recorded entry price, since-launch was null for every
   * basket entered as symbols and weights, and for the index it fell back to
   * "the longest window with data" — a five-year index return sitting next to a
   * basket three months old.
   */
  const stockStartDays = new Map(
    stocks.map((st) => [
      st.symbol.toUpperCase(),
      st.createdAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
    ]),
  );
  const { rows: dailyRows, baselines } = buildDailyComparison(
    loaded,
    benchSeries,
    basket.createdAt,
    stockStartDays,
  );

  /*
   * Replaced wholesale rather than appended.
   *
   * A rebalance changes the weights, and a weight change moves every past day
   * in the series — appending today's row would leave a history computed under
   * weights the basket no longer has. Recomputing is a few hundred rows for
   * even an old basket, and it cannot drift.
   */
  await prisma.$transaction([
    prisma.finuerBasketDailyReturn.deleteMany({ where: { basketId } }),
    ...(dailyRows.length
      ? [
          prisma.finuerBasketDailyReturn.createMany({
            data: dailyRows.map((r) => ({
              basketId,
              date: new Date(`${r.day}T00:00:00.000Z`),
              basketReturnPct: r.basketReturnPct,
              benchmarkReturnPct: r.benchmarkReturnPct,
            })),
          }),
        ]
      : []),
  ]);

  /*
   * The last day each side actually has a figure for — and, for the verdict,
   * the last day they share.
   *
   * This was simply the final row, which assumed both sides settle on the same
   * calendar day. They do not. The sweep caps every series at the last settled
   * NSE session, so an Indian basket benchmarked against the S&P has a figure
   * of its own on that day and a null for the index, whose session has not
   * opened yet at 17:00 IST. The final row therefore always carried a null
   * benchmark, `benchmarkSinceLaunch` was always null, and the card said "Not
   * benchmarked" about a basket with a benchmark and a year of data behind it.
   *
   * Each side now reports from its own newest settled day, so neither is hidden
   * by the other's calendar. The verdict is stricter: it is only computed where
   * both sides have a figure on the same day, because "beat the index" means
   * nothing if the two numbers were measured to different dates.
   */
  const latestBasketRow = [...dailyRows].reverse().find((r) => r.basketReturnPct != null);
  const latestBenchRow = [...dailyRows].reverse().find((r) => r.benchmarkReturnPct != null);
  const latestBothRow = [...dailyRows]
    .reverse()
    .find((r) => r.basketReturnPct != null && r.benchmarkReturnPct != null);
  const latest = dailyRows[dailyRows.length - 1];

  // Risk-adjusted context for the excess return. Null when the two series do
  // not overlap enough for the regression to mean anything.
  const beta = computeBeta(basketSeries, benchSeries);

  /*
   * Every window is the basket's own, not the holdings'.
   *
   * b.oneMonth and friends are still computed above — they price the holdings
   * over that window regardless of when the basket was created — but they are
   * no longer what is published. A basket younger than the window reports
   * nothing for it, which is what "we don't have historical performance for a
   * newly created basket yet" means in a column.
   */
  const basketWindow = (days: number) => windowFromSeries(dailyRows, days, (r) => r.basketReturnPct);
  const benchWindow = (days: number) => windowFromSeries(dailyRows, days, (r) => r.benchmarkReturnPct);

  const oneMonthReturn = basketWindow(PERIOD_DAYS.oneMonth);
  const threeMonthReturn = basketWindow(PERIOD_DAYS.threeMonth);
  const sixMonthReturn = basketWindow(PERIOD_DAYS.sixMonth);
  const oneYearReturn = basketWindow(PERIOD_DAYS.oneYear);
  const threeYearReturn = basketWindow(PERIOD_DAYS.threeYear);
  const fiveYearReturn = basketWindow(PERIOD_DAYS.fiveYear);
  // Since launch now means since the basket was created, which is what it
  // sounds like. The entry-price reading is the fallback for a basket whose
  // holdings have no series at all.
  const sinceLaunchReturn = latestBasketRow?.basketReturnPct ?? b.since_launch ?? null;

  // The index over the same windows and the same days, so a row compares like
  // with like — it is measured from the basket's inception too.
  const benchmarkOneMonth = benchWindow(PERIOD_DAYS.oneMonth);
  const benchmarkThreeMonth = benchWindow(PERIOD_DAYS.threeMonth);
  const benchmarkSixMonth = benchWindow(PERIOD_DAYS.sixMonth);
  const benchmarkOneYear = benchWindow(PERIOD_DAYS.oneYear);
  const benchmarkThreeYear = benchWindow(PERIOD_DAYS.threeYear);
  const benchmarkFiveYear = benchWindow(PERIOD_DAYS.fiveYear);
  const benchmarkSinceLaunch = latestBenchRow?.benchmarkReturnPct ?? null;

  /*
   * Judge on the span the basket has actually existed for.
   *
   * Two earlier readings were both wrong. Comparing since-launch alone meant
   * comparing a null against a null, because since-launch needed a hand-entered
   * entry price almost no basket had, and everything fell to the
   * "underperforming" default. Comparing "the longest window both sides have"
   * replaced that with something worse: a basket three months old was being
   * judged on its holdings' five-year return against the index's five-year
   * return — years it did not exist for. Nifty Large Cap Core was labelled
   * underperforming while sitting at +10.3% against the index's +7.5%.
   *
   * The daily series fixes the premise: both sides now start on the basket's
   * creation date, so the comparison is like for like. The window fallback
   * stays for a basket whose holdings return no series at all.
   */
  const comparable = (["fiveYear", "threeYear", "oneYear", "sixMonth", "threeMonth", "oneMonth"] as const)
    .find((w) => b[w] != null && bm[w] != null);
  const performanceStatus = latestBothRow
    ? computePerformanceStatus(latestBothRow.basketReturnPct, latestBothRow.benchmarkReturnPct)
    : comparable
      ? computePerformanceStatus(b[comparable] ?? null, bm[comparable] ?? null)
      : computePerformanceStatus(sinceLaunchReturn, benchmarkSinceLaunch);

  const payload = {
    oneMonthReturn,
    threeMonthReturn,
    sixMonthReturn,
    oneYearReturn,
    threeYearReturn,
    fiveYearReturn,
    sinceLaunchReturn,
    benchmarkOneMonth,
    benchmarkThreeMonth,
    benchmarkSixMonth,
    benchmarkOneYear,
    benchmarkThreeYear,
    benchmarkFiveYear,
    benchmarkSinceLaunch,
    performanceStatus,
    beta: beta == null ? null : round4(beta),
    lastCalculatedAt: new Date(),
  };

  await prisma.finuerBasketPerformance.upsert({
    where: { basketId },
    create: { basketId, ...payload },
    update: payload,
  });

  /*
   * Refresh stored CMP from the prices resolved above — no second round trip —
   * and record the price each holding started from if nobody has.
   *
   * entryPrice is what the holdings table shows a return against. Left empty it
   * showed a weight and a price and no answer to "how is this one doing", which
   * is the first thing anyone looks for. An admin-entered price is never
   * overwritten: that is a real cost basis and this is only a baseline.
   */
  for (const stock of stocks) {
    const data: { cmp?: number; entryPrice?: number } = {};

    const ltp = prices.get(stock.symbol.toUpperCase());
    if (ltp != null && ltp !== toNumber(stock.cmp)) data.cmp = ltp;

    const base = baselines.get(stock.symbol.toUpperCase());
    if (toNumber(stock.entryPrice) == null && base) data.entryPrice = base.price;

    if (Object.keys(data).length) {
      await prisma.finuerBasketStock.update({ where: { id: stock.id }, data });
    }
  }

  return prisma.finuerBasketPerformance.findUnique({ where: { basketId } });
}

/**
 * A single instrument's current price.
 *
 * Goes through loadSeries so quote resolution lives in exactly one place —
 * including its fallback to the newest candle close when the live quote is
 * rate-limited.
 */
async function resolveLtp(
  symbol: string,
  exchange: string,
  fallback: number | null,
): Promise<number | null> {
  const { current } = await loadSeries(symbol, exchange, fallback);
  return current;
}

export async function fetchEntryPrice(symbol: string, exchange: string): Promise<number | null> {
  return resolveLtp(symbol, exchange, null);
}

