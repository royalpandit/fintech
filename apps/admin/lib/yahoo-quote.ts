import "server-only";

import { fetchJson } from "@/lib/provider-failover";
import type { ExtendedQuoteData, CandleInterval } from "@/lib/dhan";
import type { QuoteInstrument } from "@/lib/dhan";
import { unixSecToIsoIst } from "@/lib/nse-market-time";

/**
 * Yahoo Finance as a standby quote source for Indian instruments.
 *
 * Dhan is the primary feed and stays that way: it is the only one that can
 * price the whole instrument master, and its access token is what the paper
 * order path already trusts. But the token expires every day, and when it does
 * every Dhan call returns `808 Authentication Failed` — which emptied the
 * entire Markets tab, indices and all, until somebody noticed and rotated it.
 *
 * A read-only public feed behind it turns that from an outage into a
 * degradation. What Yahoo cannot do is fill orders: it has no security ids and
 * no depth, so lib/paper-market-quote.ts deliberately does NOT fall back here.
 * A trade filled against a delayed third-party price would be worse than a
 * trade that is refused.
 *
 * Yahoo's data is delayed (typically ~15 minutes for NSE) and unofficial, so
 * every row it produces is tagged and the UI says where the numbers came from.
 */

const BASE = (process.env.YAHOO_FINANCE_BASE_URL || "https://query1.finance.yahoo.com/v8/finance/chart")
  .replace(/\/$/, "");

// Yahoo blocks the default undici agent string.
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  Accept: "application/json",
};

/**
 * Indices carry Yahoo's own tickers; cash equities are the NSE symbol with a
 * ".NS" suffix. Anything not listed here (derivatives, and any instrument whose
 * Dhan trading symbol is not a plain NSE ticker) has no Yahoo equivalent and is
 * skipped rather than guessed at.
 */
const INDEX_TICKERS: Record<string, string> = {
  "NIFTY 50": "^NSEI",
  NIFTY: "^NSEI",
  "NIFTY BANK": "^NSEBANK",
  BANKNIFTY: "^NSEBANK",
  SENSEX: "^BSESN",
  "NIFTY NEXT 50": "^NSMIDCP",
  "INDIA VIX": "^INDIAVIX",
};

export function yahooTickerFor(symbol: string, exchange: string): string | null {
  const sym = symbol.trim().toUpperCase();
  const exch = exchange.trim().toUpperCase();

  const index = INDEX_TICKERS[sym];
  if (index) return index;

  /*
   * A symbol that is already a Yahoo ticker is used as given.
   *
   * The table above only covers the handful of Indian indices this app quotes
   * itself, and a basket benchmark can be any index — ^GSPC, ^NDX, ^NSEMDCP50.
   * Extending the table by guessing was the alternative and it does not work:
   * ^CNXMIDCAP and ^CRSMID both read like Nifty tickers and both 404. These now
   * come from Yahoo's own index search instead, which returns them in Yahoo's
   * spelling — including NIFTY_MIDCAP_100.NS and SNSX50.BO.
   *
   * Two shapes qualify: a leading caret, and a suffixed ticker carrying a dot.
   * Neither can be a plain NSE cash symbol — those are letters, digits, "&" and
   * "-" — so there is nothing here to confuse them with.
   */
  if (/^\^[A-Z0-9._-]+$/.test(sym)) return sym;
  if (/^[A-Z0-9][A-Z0-9_-]*\.[A-Z]{1,3}$/.test(sym)) return sym;
  // Futures and FX carry an "=" — GC=F is gold, USDINR=X the rupee. A commodity
  // basket is benchmarked against the metal itself, and no cash ticker has one.
  if (/^[A-Z0-9]+=[A-Z]$/.test(sym)) return sym;
  // An index we have no mapping for: a ".NS" guess would resolve to something
  // else entirely, so return nothing.
  if (exch === "IDX_I") return null;

  if (exch === "BSE") return `${sym.replace(/-EQ$/, "")}.BO`;
  if (exch === "NSE" || exch === "NSE_EQ" || exch === "") {
    const clean = sym.replace(/-EQ$/, "");
    // Yahoo tickers are alphanumeric plus & and -; a space means this is not a
    // plain cash ticker.
    if (!/^[A-Z0-9&-]+$/.test(clean)) return null;
    return `${clean}.NS`;
  }
  return null;
}

type YahooChart = {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        fiftyTwoWeekHigh?: number;
        fiftyTwoWeekLow?: number;
      };
      indicators?: { quote?: Array<{ open?: (number | null)[]; close?: (number | null)[] }> };
    }>;
    error?: { description?: string } | null;
  };
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The previous session's close, taken from the daily bars.
 *
 * Not `chartPreviousClose`: that is the close before the *range* begins, so on
 * the 5-day chart this endpoint requests it is six sessions old. It priced
 * BHARTIARTL at +6.46% against a +2.38% day and printed NIFTY and SENSEX green
 * on a day both were red. `previousClose` would be right but comes back empty
 * here, so the series is the only honest source.
 *
 * The last daily bar is always the most recent session — forming while the
 * market is open, settled once it closes — and `regularMarketPrice` is always
 * that session's price. So the bar before it is the previous close, in every
 * case: mid-session, after the close, and over a weekend, where the change
 * being quoted is the last session's, which is what a reader expects.
 *
 * This used to decide by comparing the last bar's close to the live price
 * within a paisa. The two come from different parts of Yahoo's reply and are
 * not guaranteed to agree to the paisa on a forming bar; when they differed the
 * function returned today's own close as the previous one, and the instrument
 * silently printed a 0% day.
 *
 * Exported because the global board and the AI agents' market block each had
 * their own copy of this reasoning, and one of them still had the
 * `chartPreviousClose` bug this comment describes.
 */
export function previousCloseFromSeries(
  closes: (number | null)[] | undefined,
  fallback: number,
): number {
  const valid = (closes ?? []).filter((c): c is number => c != null && Number.isFinite(c) && c > 0);
  if (valid.length >= 2) return valid[valid.length - 2]!;
  // A single bar is the current session with nothing before it to compare to.
  return fallback;
}

async function fetchOne(
  inst: QuoteInstrument & { tradingSymbol: string },
): Promise<ExtendedQuoteData | null> {
  const ticker = yahooTickerFor(inst.tradingSymbol, inst.exchange);
  if (!ticker) return null;

  const data = await fetchJson<YahooChart>(
    `${BASE}/${encodeURIComponent(ticker)}?interval=1d&range=5d`,
    { headers: HEADERS, timeoutMs: 8_000 },
  );

  const result = data.chart?.result?.[0];
  const meta = result?.meta;
  const ltp = num(meta?.regularMarketPrice);
  if (ltp <= 0) return null;

  const bars = result?.indicators?.quote?.[0];
  const prevClose = previousCloseFromSeries(
    bars?.close,
    // Only reached when the series has fewer than two bars. `previousClose` is
    // the right field and `chartPreviousClose` the six-sessions-old one, so
    // they are tried in that order.
    num(meta?.previousClose ?? meta?.chartPreviousClose),
  );

  // Today's open is the last daily bar's open — the meta block has no open.
  const opens = bars?.open ?? [];
  const open = num(opens[opens.length - 1]);

  const netChange = prevClose ? ltp - prevClose : 0;

  return {
    exchange: inst.exchange,
    tradingSymbol: inst.tradingSymbol,
    symbolToken: inst.symboltoken,
    open: open || ltp,
    high: num(meta?.regularMarketDayHigh) || ltp,
    low: num(meta?.regularMarketDayLow) || ltp,
    close: prevClose,
    ltp,
    netChange,
    percentChange: prevClose ? (netChange / prevClose) * 100 : 0,
    tradeVolume: num(meta?.regularMarketVolume),
    week52High: num(meta?.fiftyTwoWeekHigh) || undefined,
    week52Low: num(meta?.fiftyTwoWeekLow) || undefined,
  };
}

/**
 * Quotes for as many of `instruments` as Yahoo can price.
 *
 * One request per symbol — Yahoo's batch quote endpoint now demands a
 * cookie/crumb pair, and this chart endpoint does not. Requests run together
 * because they are independent and, unlike Dhan, are not sharing one serialized
 * REST chain.
 *
 * Partial results are returned rather than thrown away: a single delisted or
 * misnamed ticker should not blank the board.
 */
export async function getYahooQuotes(
  instruments: (QuoteInstrument & { tradingSymbol: string })[],
): Promise<ExtendedQuoteData[]> {
  if (!instruments.length) return [];
  const settled = await Promise.allSettled(instruments.map(fetchOne));
  const out: ExtendedQuoteData[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled" && r.value) out.push(r.value);
  }
  if (!out.length) throw new Error("Yahoo returned no usable quotes");
  return out;
}

/* -- Index search --------------------------------------------------------- */

export type YahooIndex = {
  /** The Yahoo ticker, e.g. "^NSEI" or "NIFTYBEES.NS". */
  symbol: string;
  /** Yahoo's own name for it, e.g. "NIFTY 50". */
  name: string;
  /** Yahoo's exchange label, e.g. "NSE" — for display, not for resolution. */
  exchange: string;
  /** What it is, so the person choosing can tell them apart. */
  kind: "index" | "etf";
};

/**
 * Indices matching a query, from Yahoo's own search.
 *
 * Benchmarks used to be typed in by hand, name and ticker both, which is two
 * ways to be wrong: a name nobody can price and a ticker that looks plausible
 * and 404s. ^CNXMIDCAP and ^CRSMID both read like Nifty tickers and neither
 * exists; the search finds ^CRSLDX for "Nifty 500" and NIFTY_MIDCAP_100.NS for
 * the midcaps, which no amount of guessing would have produced.
 *
 * Filtered to quoteType INDEX: the same endpoint returns equities, funds and
 * currencies, and a basket is benchmarked against an index.
 *
 * Returns [] rather than throwing — an admin typing into a search box should
 * get "nothing found", not a failed page.
 */
type YahooSearchQuote = {
  symbol?: string;
  shortname?: string;
  longname?: string;
  exchDisp?: string;
  quoteType?: string;
};

async function searchYahoo(query: string): Promise<YahooSearchQuote[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  try {
    const data = await fetchJson<{ quotes?: YahooSearchQuote[] }>(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}` +
        "&quotesCount=12&newsCount=0&enableFuzzyQuery=false",
      { headers: HEADERS, timeoutMs: 8_000 },
    );
    return data.quotes ?? [];
  } catch {
    // Someone is typing into a search box; "nothing found" is the right answer
    // to a failed request, not an error page.
    return [];
  }
}

/*
 * An Indian ETF, as Yahoo files it.
 *
 * Yahoo tags Nifty BeES and the rest quoteType EQUITY, not ETF — the ETF filter
 * returns nothing for any Indian fund — so a benchmark search that trusted the
 * type could only ever offer indices. The brief asks for the other half: a
 * Solar basket measured against a solar ETF, a Banking basket against a banking
 * index or ETF. The name is what actually distinguishes them, and Indian funds
 * carry "ETF" or the "BeES" suffix in theirs.
 */
function looksLikeFund(symbol: string, name: string): boolean {
  if (!/\.(NS|BO)$/i.test(symbol)) return false;
  return /ETF|BEES|FUND/i.test(name);
}

/** Indices and Indian ETFs a basket can be measured against. */
export async function searchYahooIndices(query: string): Promise<YahooIndex[]> {
  const out: YahooIndex[] = [];
  const seen = new Set<string>();

  for (const row of await searchYahoo(query)) {
    const symbol = row.symbol?.trim();
    const name = (row.shortname || row.longname)?.trim();
    if (!symbol || !name || seen.has(symbol.toUpperCase())) continue;

    const kind: "index" | "etf" | null =
      row.quoteType === "INDEX"
        ? "index"
        : (row.quoteType === "ETF" || row.quoteType === "EQUITY") && looksLikeFund(symbol, name)
          ? "etf"
          : null;
    if (!kind) continue;

    seen.add(symbol.toUpperCase());
    out.push({ symbol, name, exchange: row.exchDisp?.trim() || "", kind });
  }

  // Indices first: for most baskets that is the benchmark, and a fund tracking
  // the same index carries a fee the index does not.
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "index" ? -1 : 1));
}

export type YahooEquity = {
  /** The bare ticker a basket stores, e.g. "RELIANCE". */
  symbol: string;
  name: string;
  /** NSE or BSE, derived from the suffix rather than Yahoo's display label. */
  exchange: "NSE" | "BSE";
};

/**
 * Indian equities matching a query, from the feed the baskets are priced on.
 *
 * The basket's returns are computed from Yahoo candles, so a holding picked
 * from any other list is a holding that may quietly price at nothing: the
 * series comes back empty, the stock is dropped from every day of the
 * comparison, and the basket silently reports on the rest. Searching the same
 * source the maths uses is what stops that at the point of choosing.
 *
 * ".NS" and ".BO" decide the exchange — Yahoo's own label says "Bombay" for one
 * and "NSE" for the other, and the suffix is what the resolver understands.
 */
export async function searchYahooEquities(query: string): Promise<YahooEquity[]> {
  const out: YahooEquity[] = [];
  const seen = new Set<string>();

  for (const row of await searchYahoo(query)) {
    if (row.quoteType !== "EQUITY") continue;
    const yahooSymbol = row.symbol?.trim().toUpperCase() ?? "";
    const match = /^(.+)\.(NS|BO)$/.exec(yahooSymbol);
    if (!match) continue;

    const symbol = match[1]!;
    const exchange = match[2] === "BO" ? "BSE" : "NSE";
    const name = (row.shortname || row.longname)?.trim();
    if (!name) continue;

    const key = `${exchange}:${symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ symbol, name, exchange });
  }
  return out;
}

/* -- Historical candles -------------------------------------------------- */

export type YahooCandle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

/** Map Dhan intervals to Yahoo Finance interval strings. */
const YAHOO_INTERVAL: Partial<Record<CandleInterval, string>> = {
  ONE_MINUTE:     "1m",
  THREE_MINUTE:   "5m",
  FIVE_MINUTE:    "5m",
  TEN_MINUTE:     "15m",
  FIFTEEN_MINUTE: "15m",
  THIRTY_MINUTE:  "30m",
  ONE_HOUR:       "1h",
  ONE_DAY:        "1d",
};

/** Convert a day count to the nearest Yahoo range param. */
function daysToYahooRange(days: number): string {
  if (days <= 5)   return "5d";
  if (days <= 30)  return "1mo";
  if (days <= 90)  return "3mo";
  if (days <= 180) return "6mo";
  if (days <= 365) return "1y";
  if (days <= 730) return "2y";
  return "5y";
}

type YahooChartFull = {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
    }>;
    error?: { description?: string } | null;
  };
};

/**
 * Historical OHLCV candles from Yahoo Finance.
 *
 * Used as a fallback when Dhan's candle API is unavailable (expired token,
 * rate limit, or network failure). Yahoo data is ~15 min delayed for NSE and
 * unofficial — every caller that surfaces it should label the source.
 *
 * Returns an empty array (never throws) so the candle route can decide whether
 * to serve stale Dhan data, Yahoo data, or an error.
 */
export async function getYahooCandles(opts: {
  tradingSymbol: string;
  exchange: string;
  interval: CandleInterval;
  days: number;
}): Promise<YahooCandle[]> {
  const ticker = yahooTickerFor(opts.tradingSymbol, opts.exchange);
  if (!ticker) return [];

  const yInterval = YAHOO_INTERVAL[opts.interval] ?? "1d";
  const range = daysToYahooRange(opts.days);

  try {
    const data = await fetchJson<YahooChartFull>(
      `${BASE}/${encodeURIComponent(ticker)}?interval=${yInterval}&range=${range}`,
      { headers: HEADERS, timeoutMs: 10_000 },
    );

    const result = data.chart?.result?.[0];
    const timestamps = result?.timestamp;
    const quote = result?.indicators?.quote?.[0];

    if (!timestamps?.length || !quote) return [];

    const candles: YahooCandle[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const o = quote.open?.[i];
      const h = quote.high?.[i];
      const l = quote.low?.[i];
      const c = quote.close?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({
        timestamp: unixSecToIsoIst(timestamps[i]!),
        open:   o,
        high:   h,
        low:    l,
        close:  c,
        volume: quote.volume?.[i] ?? 0,
      });
    }
    return candles;
  } catch {
    return [];
  }
}
