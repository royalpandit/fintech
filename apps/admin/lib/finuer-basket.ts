import { Prisma } from "@prisma/client";
import type {
  FinuerBasket,
  FinuerBasketPerformance,
  FinuerBasketStock,
  FinuerBasketType,
  FinuerBenchmark,
  FinuerMarket,
  User,
} from "@prisma/client";

type Decimal = Prisma.Decimal;

export const FINUER_BASKET_TIME_PERIODS = [
  "1_month",
  "3_months",
  "6_months",
  "1_year",
  "3_years",
  "5_years",
  "since_launch",
] as const;

export type FinuerBasketTimePeriod = (typeof FINUER_BASKET_TIME_PERIODS)[number];

export const FINUER_BASKET_SORT_ORDERS = ["highest_return", "lowest_return"] as const;
export type FinuerBasketSortOrder = (typeof FINUER_BASKET_SORT_ORDERS)[number];

export type BasketReturnField =
  | "oneMonthReturn"
  | "threeMonthReturn"
  | "sixMonthReturn"
  | "oneYearReturn"
  | "threeYearReturn"
  | "fiveYearReturn"
  | "sinceLaunchReturn";

export type BenchmarkReturnField =
  | "benchmarkOneMonth"
  | "benchmarkThreeMonth"
  | "benchmarkSixMonth"
  | "benchmarkOneYear"
  | "benchmarkThreeYear"
  | "benchmarkFiveYear"
  | "benchmarkSinceLaunch";

const RETURN_FIELD_MAP: Record<FinuerBasketTimePeriod, BasketReturnField> = {
  "1_month": "oneMonthReturn",
  "3_months": "threeMonthReturn",
  "6_months": "sixMonthReturn",
  "1_year": "oneYearReturn",
  "3_years": "threeYearReturn",
  "5_years": "fiveYearReturn",
  since_launch: "sinceLaunchReturn",
};

const BENCHMARK_FIELD_MAP: Record<FinuerBasketTimePeriod, BenchmarkReturnField> = {
  "1_month": "benchmarkOneMonth",
  "3_months": "benchmarkThreeMonth",
  "6_months": "benchmarkSixMonth",
  "1_year": "benchmarkOneYear",
  "3_years": "benchmarkThreeYear",
  "5_years": "benchmarkFiveYear",
  since_launch: "benchmarkSinceLaunch",
};

export type FinuerBasketWithRelations = FinuerBasket & {
  // Nullable since the three catalogues became independent: deleting a market,
  // type or benchmark unlinks the baskets that used it instead of being
  // refused, so a basket can legitimately have no label of a given kind.
  market: FinuerMarket | null;
  type: FinuerBasketType | null;
  benchmark: FinuerBenchmark | null;
  performance: FinuerBasketPerformance | null;
  createdBy?: Pick<User, "id" | "fullName" | "email"> | null;
  stocks?: FinuerBasketStock[] | Pick<FinuerBasketStock, "symbol" | "stockName">[];
  rebalanceEvents?: import("@prisma/client").FinuerBasketRebalanceEvent[];
  dailyReturns?: import("@prisma/client").FinuerBasketDailyReturn[];
  _count?: { stocks: number };
};

export function toNumber(value: Decimal | number | null | undefined): number | null {
  if (value == null) return null;
  return typeof value === "number" ? value : Number(value);
}

export function formatReturnPct(value: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function parseTimePeriod(value: string | null | undefined): FinuerBasketTimePeriod {
  if (value && FINUER_BASKET_TIME_PERIODS.includes(value as FinuerBasketTimePeriod)) {
    return value as FinuerBasketTimePeriod;
  }
  return "1_year";
}

export function parseSortOrder(value: string | null | undefined): FinuerBasketSortOrder | null {
  if (value && FINUER_BASKET_SORT_ORDERS.includes(value as FinuerBasketSortOrder)) {
    return value as FinuerBasketSortOrder;
  }
  return null;
}

export function getReturnField(timePeriod: FinuerBasketTimePeriod): BasketReturnField {
  return RETURN_FIELD_MAP[timePeriod];
}

export function getBenchmarkField(timePeriod: FinuerBasketTimePeriod): BenchmarkReturnField {
  return BENCHMARK_FIELD_MAP[timePeriod];
}

/**
 * Level with the benchmark, within this much.
 *
 * Exact equality never happens with returns carried to four decimals, so
 * "matching the index" needs a band. A quarter of a percentage point over any
 * window these baskets report is noise, not stock selection.
 */
export const NEUTRAL_BAND_PCT = 0.25;

export function computePerformanceStatus(
  basketReturn: number | null,
  benchmarkReturn: number | null,
): "outperforming" | "underperforming" | "neutral" {
  // No comparison is not a bad result. Callers that can tell the difference
  // use the `benchmarked` flag; this is the safe reading for those that cannot.
  if (basketReturn == null || benchmarkReturn == null) return "neutral";
  const difference = basketReturn - benchmarkReturn;
  if (Math.abs(difference) <= NEUTRAL_BAND_PCT) return "neutral";
  return difference > 0 ? "outperforming" : "underperforming";
}

export function computeStoredPerformanceStatus(
  performance: Pick<
    FinuerBasketPerformance,
    "sinceLaunchReturn" | "benchmarkSinceLaunch"
  > | null,
): "outperforming" | "underperforming" | "neutral" {
  if (!performance) return "neutral";
  return computePerformanceStatus(
    toNumber(performance.sinceLaunchReturn),
    toNumber(performance.benchmarkSinceLaunch),
  );
}

export type PerformanceInput = {
  oneMonthReturn?: number | null;
  threeMonthReturn?: number | null;
  sixMonthReturn?: number | null;
  oneYearReturn?: number | null;
  threeYearReturn?: number | null;
  fiveYearReturn?: number | null;
  sinceLaunchReturn?: number | null;
  benchmarkOneMonth?: number | null;
  benchmarkThreeMonth?: number | null;
  benchmarkSixMonth?: number | null;
  benchmarkOneYear?: number | null;
  benchmarkThreeYear?: number | null;
  benchmarkFiveYear?: number | null;
  benchmarkSinceLaunch?: number | null;
};

export function normalizePerformanceInput(raw: unknown): PerformanceInput {
  if (!raw || typeof raw !== "object") return {};
  const body = raw as Record<string, unknown>;
  const num = (key: string) => {
    const v = body[key];
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    oneMonthReturn: num("oneMonthReturn"),
    threeMonthReturn: num("threeMonthReturn"),
    sixMonthReturn: num("sixMonthReturn"),
    oneYearReturn: num("oneYearReturn"),
    threeYearReturn: num("threeYearReturn"),
    fiveYearReturn: num("fiveYearReturn"),
    sinceLaunchReturn: num("sinceLaunchReturn"),
    benchmarkOneMonth: num("benchmarkOneMonth"),
    benchmarkThreeMonth: num("benchmarkThreeMonth"),
    benchmarkSixMonth: num("benchmarkSixMonth"),
    benchmarkOneYear: num("benchmarkOneYear"),
    benchmarkThreeYear: num("benchmarkThreeYear"),
    benchmarkFiveYear: num("benchmarkFiveYear"),
    benchmarkSinceLaunch: num("benchmarkSinceLaunch"),
  };
}

export function serializePerformance(
  performance: FinuerBasketPerformance | null,
  timePeriod: FinuerBasketTimePeriod = "1_year",
) {
  if (!performance) {
    return {
      oneMonthReturn: null,
      threeMonthReturn: null,
      sixMonthReturn: null,
      oneYearReturn: null,
      threeYearReturn: null,
      fiveYearReturn: null,
      sinceLaunchReturn: null,
      benchmarkOneMonth: null,
      benchmarkThreeMonth: null,
      benchmarkSixMonth: null,
      benchmarkOneYear: null,
      benchmarkThreeYear: null,
      benchmarkFiveYear: null,
      benchmarkSinceLaunch: null,
      basketReturn: null,
      benchmarkReturn: null,
      performanceStatus: "neutral" as const,
      /*
       * Whether there is anything to compare against at all.
       *
       * The status enum has two values, so "behind the index" and "no index"
       * both come out as "underperforming" — a basket whose benchmark was
       * deleted would be publicly labelled a loser on no evidence. The flag
       * lets the card and the detail page say "not benchmarked" instead.
       */
      benchmarked: false,
    };
  }

  const basketField = getReturnField(timePeriod);
  const benchmarkField = getBenchmarkField(timePeriod);
  const basketReturn = toNumber(performance[basketField]);
  const benchmarkReturn = toNumber(performance[benchmarkField]);

  /*
   * The verdict is about the basket, not about whichever window is on screen.
   *
   * It used to be computed from the selected period, so Nifty Large Cap Core —
   * three months old, +10.3% against the index's +7.5% since creation — was
   * labelled "Underperforming" because the page happened to default to the
   * one-year window, where the comparison is the holdings' own year against the
   * index's year, months of which the basket did not exist for. Since creation
   * is the one span both sides genuinely share.
   */
  const sinceLaunch = toNumber(performance.sinceLaunchReturn);
  const benchmarkSince = toNumber(performance.benchmarkSinceLaunch);
  const performanceStatus = computePerformanceStatus(sinceLaunch, benchmarkSince);

  return {
    oneMonthReturn: toNumber(performance.oneMonthReturn),
    threeMonthReturn: toNumber(performance.threeMonthReturn),
    sixMonthReturn: toNumber(performance.sixMonthReturn),
    oneYearReturn: toNumber(performance.oneYearReturn),
    threeYearReturn: toNumber(performance.threeYearReturn),
    fiveYearReturn: toNumber(performance.fiveYearReturn),
    sinceLaunchReturn: toNumber(performance.sinceLaunchReturn),
    benchmarkOneMonth: toNumber(performance.benchmarkOneMonth),
    benchmarkThreeMonth: toNumber(performance.benchmarkThreeMonth),
    benchmarkSixMonth: toNumber(performance.benchmarkSixMonth),
    benchmarkOneYear: toNumber(performance.benchmarkOneYear),
    benchmarkThreeYear: toNumber(performance.benchmarkThreeYear),
    benchmarkFiveYear: toNumber(performance.benchmarkFiveYear),
    benchmarkSinceLaunch: toNumber(performance.benchmarkSinceLaunch),
    basketReturn,
    benchmarkReturn,
    performanceStatus,
    /*
     * The headline difference, in percentage points, since inception.
     *
     * Not the selected window's: the windows are bounded by the basket's own
     * life now, so a young basket has none of the longer ones and the headline
     * would read "—" on a basket that is plainly ahead. Cumulative is the one
     * comparison every basket has from its first session.
     */
    cumulativeExcess:
      sinceLaunch != null && benchmarkSince != null
        ? Math.round((sinceLaunch - benchmarkSince) * 100) / 100
        : null,
    benchmarked: benchmarkSince != null,
    storedPerformanceStatus: performance.performanceStatus,
  };
}

export function serializeMarket(market: FinuerMarket) {
  return {
    id: market.id,
    name: market.name,
    status: market.status,
    createdAt: market.createdAt.toISOString(),
    updatedAt: market.updatedAt.toISOString(),
  };
}

export function serializeType(type: FinuerBasketType) {
  return {
    id: type.id,
    name: type.name,
    status: type.status,
    createdAt: type.createdAt.toISOString(),
    updatedAt: type.updatedAt.toISOString(),
  };
}

export function serializeBenchmark(benchmark: FinuerBenchmark) {
  return {
    id: benchmark.id,
    name: benchmark.name,
    // The ticker is what the daily comparison is actually fetched under, so the
    // admin list shows it: a benchmark with no symbol silently produces no
    // comparison at all.
    symbol: benchmark.symbol,
    exchange: benchmark.exchange,
    createdAt: benchmark.createdAt.toISOString(),
    updatedAt: benchmark.updatedAt.toISOString(),
  };
}

export function serializeBasketStock(stock: FinuerBasketStock) {
  const cmp = toNumber(stock.cmp);
  const entryPrice = toNumber(stock.entryPrice);

  return {
    id: stock.id,
    basketId: stock.basketId,
    symbol: stock.symbol,
    stockName: stock.stockName,
    exchange: stock.exchange,
    weightPct: toNumber(stock.weightPct),
    cmp,
    entryPrice,
    /*
     * How this holding has done since the basket started holding it.
     *
     * Both numbers were already sent and neither was ever subtracted, so the
     * holdings list showed a weight and a price and no answer to the first
     * question anyone asks of it. The baseline is written by the end-of-day
     * calculation — the close on the day the holding entered the basket —
     * unless an admin recorded a real entry price, which wins.
     */
    returnPct:
      cmp != null && entryPrice != null && entryPrice > 0
        ? Math.round(((cmp - entryPrice) / entryPrice) * 10000) / 100
        : null,
    sortOrder: stock.sortOrder,
  };
}

/** One session of the basket-against-index comparison, for the detail chart. */
export function serializeDailyReturn(row: {
  date: Date;
  basketReturnPct: Decimal | null;
  benchmarkReturnPct: Decimal | null;
}) {
  return {
    // Date-only: this is a trading day, not an instant.
    date: row.date.toISOString().slice(0, 10),
    basket: toNumber(row.basketReturnPct),
    benchmark: toNumber(row.benchmarkReturnPct),
  };
}

export function serializeRebalanceEvent(
  event: {
    id: number;
    action: string;
    symbol: string;
    stockName: string | null;
    oldWeight: Decimal | null;
    newWeight: Decimal | null;
    reason: string | null;
    createdAt: Date;
  },
) {
  return {
    id: event.id,
    action: event.action,
    symbol: event.symbol,
    stockName: event.stockName,
    oldWeight: toNumber(event.oldWeight),
    newWeight: toNumber(event.newWeight),
    reason: event.reason,
    createdAt: event.createdAt.toISOString(),
  };
}

export function serializeBasket(
  basket: FinuerBasketWithRelations,
  timePeriod: FinuerBasketTimePeriod = "1_year",
  options?: { includeStocks?: boolean; includeRebalance?: boolean },
) {
  const stocks = basket.stocks?.filter((s) => !s.deletedAt).map(serializeBasketStock) ?? [];
  const stockCount = basket._count?.stocks ?? stocks.length;
  const perf = serializePerformance(basket.performance, timePeriod);
  /*
   * Two different numbers, deliberately kept apart.
   *
   * `excessReturn` is the plain difference — what the basket did minus what the
   * index did. Simple, always available, and says nothing about risk.
   *
   * `alpha` is Jensen's alpha: return above what this basket's risk level
   * predicted, using the measured beta. A basket that beat the index purely by
   * being more volatile has positive excess return but roughly zero alpha, and
   * calling that "alpha" overstates the manager's skill.
   *
   * Alpha is null whenever beta could not be measured, rather than falling back
   * to the difference — the two are not interchangeable.
   */
  const excessReturn =
    perf.basketReturn != null && perf.benchmarkReturn != null
      ? Math.round((perf.basketReturn - perf.benchmarkReturn) * 100) / 100
      : null;

  const beta = toNumber(basket.performance?.beta ?? null);
  const alpha =
    perf.basketReturn != null && perf.benchmarkReturn != null && beta != null
      ? Math.round((perf.basketReturn - beta * perf.benchmarkReturn) * 100) / 100
      : null;

  return {
    id: basket.id,
    basketName: basket.basketName,
    shortDescription: basket.shortDescription,
    methodology: basket.methodology ?? null,
    marketId: basket.marketId,
    market: basket.market?.name ?? null,
    typeId: basket.typeId,
    type: basket.type?.name ?? null,
    benchmarkId: basket.benchmarkId,
    benchmark: basket.benchmark?.name ?? null,
    status: basket.status,
    visibility: basket.visibility,
    rebalanceFrequency: basket.rebalanceFrequency,
    requiredPlan: basket.requiredPlan,
    lastRebalancedAt: basket.lastRebalancedAt?.toISOString() ?? null,
    stockCount,
    stocks: options?.includeStocks === false ? undefined : stocks,
    rebalanceEvents:
      options?.includeRebalance && "rebalanceEvents" in basket
        ? (basket as FinuerBasketWithRelations & { rebalanceEvents: Parameters<typeof serializeRebalanceEvent>[0][] })
            .rebalanceEvents?.map(serializeRebalanceEvent)
        : undefined,
    // Oldest first: the chart reads left to right, and the query takes the most
    // recent 400 sessions, which come back newest first.
    dailyReturns: basket.dailyReturns
      ? [...basket.dailyReturns].reverse().map(serializeDailyReturn)
      : undefined,
    createdBy: basket.createdBy
      ? {
          id: basket.createdBy.id,
          fullName: basket.createdBy.fullName,
          email: basket.createdBy.email,
        }
      : null,
    createdAt: basket.createdAt.toISOString(),
    updatedAt: basket.updatedAt.toISOString(),
    performance: { ...perf, excessReturn, alpha, beta },
  };
}

export function sortBasketsByReturn<T extends { performance: FinuerBasketPerformance | null }>(
  rows: T[],
  timePeriod: FinuerBasketTimePeriod,
  sortOrder: FinuerBasketSortOrder,
): T[] {
  const field = getReturnField(timePeriod);
  const dir = sortOrder === "highest_return" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const av = toNumber(a.performance?.[field]) ?? (sortOrder === "lowest_return" ? Infinity : -Infinity);
    const bv = toNumber(b.performance?.[field]) ?? (sortOrder === "lowest_return" ? Infinity : -Infinity);
    if (av === bv) return 0;
    return av < bv ? dir : -dir;
  });
}

/** API documentation metadata for Finuer Basket endpoints */
export const FINUER_BASKET_API_DOCS = {
  admin: {
    markets: {
      list: "GET /api/v1/admin/markets",
      create: "POST /api/v1/admin/markets { name, status? }",
      update: "PUT /api/v1/admin/markets/:id { name?, status? }",
      delete: "DELETE /api/v1/admin/markets/:id",
    },
    types: {
      list: "GET /api/v1/admin/types",
      create: "POST /api/v1/admin/types { name, status? }",
      update: "PUT /api/v1/admin/types/:id { name?, status? }",
      delete: "DELETE /api/v1/admin/types/:id",
    },
    benchmarks: {
      list: "GET /api/v1/admin/benchmarks?market_id=",
      create: "POST /api/v1/admin/benchmarks { marketId, name }",
      update: "PUT /api/v1/admin/benchmarks/:id { marketId?, name? }",
      delete: "DELETE /api/v1/admin/benchmarks/:id",
    },
    baskets: {
      list: "GET /api/v1/admin/baskets?market_id=&type_id=&time_period=&sort_order=&search=",
      create:
        "POST /api/v1/admin/baskets { basketName, shortDescription?, methodology?, marketId, typeId, benchmarkId, status?, visibility?, rebalanceFrequency?, requiredPlan? }",
      get: "GET /api/v1/admin/baskets/:id",
      update: "PUT /api/v1/admin/baskets/:id",
      delete: "DELETE /api/v1/admin/baskets/:id",
      activate: "PATCH /api/v1/admin/baskets/:id { status: 'active' | 'inactive' }",
      recalculate: "POST /api/v1/admin/baskets/:id/recalculate — auto-calculate performance from holdings",
      stocks: {
        list: "GET /api/v1/admin/baskets/:id/stocks",
        add: "POST /api/v1/admin/baskets/:id/stocks { symbol, stockName, exchange?, weightPct?, reason? }",
        update: "PUT /api/v1/admin/baskets/:id/stocks/:stockId",
        delete: "DELETE /api/v1/admin/baskets/:id/stocks/:stockId",
      },
      rebalanceHistory: "GET /api/v1/admin/baskets/:id/rebalance-events",
    },
  },
  user: {
    list: "GET /api/v1/baskets?market_id=&type_id=&time_period=&sort_order=&search= — active + public only",
    detail: "GET /api/v1/baskets/:id — basket with stocks + rebalance history",
  },
} as const;
