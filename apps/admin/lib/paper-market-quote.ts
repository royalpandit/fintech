import { getMutualFundByCode } from "@/lib/amfi";
import { searchSymbol } from "@/lib/dhan";
import { getYahooQuotes } from "@/lib/yahoo-quote";
import { isEquityInstrument, isIndexInstrument, isMutualFundExchange } from "@/lib/instrument-type";

export type QuoteInput = {
  symbol: string;
  token?: string | null;
  exchange?: string | null;
  tradingSymbol?: string | null;
};

// Symbol → token lookups read the scrip master, which is a large download on
// first use. Tokens are stable for the life of the process, so cache them.
const tokenCache = new Map<string, { token: string; exchange: string }>();

/**
 * Resolve a plain symbol ("RELIANCE") to its AngelOne market-data token.
 * Order entry points that only know a ticker — the paper trade form lets the
 * user type one freehand — have no token to pass, and orders used to be
 * rejected outright rather than looking one up.
 */
export async function resolveToken(
  symbol: string,
  exchange: string,
): Promise<{ token: string; exchange: string } | null> {
  const key = `${exchange}:${symbol}`;
  const cached = tokenCache.get(key);
  if (cached) return cached;

  const results = await searchSymbol(exchange, symbol);
  if (!results.length) return null;

  // Prefer the cash-market line for the exact ticker (RELIANCE-EQ) over
  // derivatives that also match the query (RELIANCE25AUGFUT, ...CE/PE).
  //
  // These used to compare against "EQ", which is Angel One's label. Dhan says
  // "EQUITY", so after the provider swap both equity branches stopped matching
  // and every stock fell through to results[0] — the first fuzzy `includes()`
  // hit in the scrip master. That resolves silently, so an order could be
  // priced against a different security. isEquityInstrument accepts both.
  const wanted = symbol.toUpperCase();
  const match =
    results.find(
      (r) =>
        isEquityInstrument(r.instrumentType) &&
        r.tradingSymbol.toUpperCase().replace(/-EQ$/, "") === wanted,
    ) ??
    results.find((r) => isEquityInstrument(r.instrumentType)) ??
    // Exact ticker match regardless of type, before falling back to fuzzy.
    results.find((r) => r.tradingSymbol.toUpperCase().replace(/-EQ$/, "") === wanted) ??
    results.find((r) => isIndexInstrument(r.instrumentType)) ??
    results[0];

  const resolved = { token: match.token, exchange: match.exchange };
  tokenCache.set(key, resolved);
  return resolved;
}

/**
 * Very short-lived quote cache for the order path.
 *
 * Every Dhan REST call is serialized through one global chain with an 850ms
 * minimum gap (lib/angelone-quote-coordinator.ts), so an order placed while the
 * Markets poll, a watchlist refresh or the basket sweep is queued waits behind
 * all of it before its own round trip even starts. That is the whole reason
 * placing a trade felt slow — the engine itself is fast; it was standing in
 * line for a price.
 *
 * Two seconds is deliberately tighter than anything the user is looking at: the
 * Markets page refreshes quotes every 10s, so a price this fresh is newer than
 * the one on screen when they clicked. It is short enough that a market order
 * still fills at a live price, and long enough that the common case — clicking
 * Buy on a row whose quote was just fetched — costs no network at all.
 */
const QUOTE_TTL_MS = 2_000;
const quoteCache = new Map<string, { ltp: number; at: number }>();

const OPTION_ID = /^OPT(IDX|STK)([A-Z&-]+?)(\d{2}-\d{2}-\d{4})(CE|PE)([\d.]+)$/;
const DHAN_OPTION_ID =
  /^([A-Z&-]+?)(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})([\d.]+)(CE|PE)$/;

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function parseOptionId(id: string) {
  const nse = OPTION_ID.exec(id);
  if (nse) {
    const [, , underlying, date, side, strike] = nse;
    const [day, month, year] = date!.split("-");
    const monthIndex = Number(month) - 1;
    if (monthIndex < 0 || monthIndex >= MONTHS.length) return null;
    return {
      underlying: underlying!,
      expiry: `${day}-${MONTHS[monthIndex]}-${year}`,
      side: side as "CE" | "PE",
      strike: Number(strike),
    };
  }

  // Dhan contracts use symbols such as RELIANCE27OCT261120CE.
  const dhan = DHAN_OPTION_ID.exec(id);
  if (!dhan) return null;
  const [, underlying, day, month, year, strike, side] = dhan;
  const monthIndex = MONTHS.findIndex(m => m.toUpperCase() === month);
  if (monthIndex < 0) return null;
  return {
    underlying: underlying!,
    expiry: `${day}-${MONTHS[monthIndex]}-20${year}`,
    side: side as "CE" | "PE",
    strike: Number(strike),
  };
}

/**
 * Price for one option leg, read back off the chain.
 *
 * An option cannot be priced the way a share is. Yahoo carries no Indian
 * contracts at all, and NSE publishes the chain but will not quote a single
 * leg, so a market order on a leg had nothing to fill against and simply hung.
 *
 * The chain it was picked from is the honest source, and it is already cached
 * for a minute, so this usually costs nothing. The price is taken server-side
 * rather than trusting a figure posted by the browser, which would let an order
 * fill at any price the caller fancied.
 *
 * Returns null when this is not an option, so cash flows on untouched.
 */
async function optionLegPrice(input: QuoteInput): Promise<number | null> {
  const id = (input.tradingSymbol || input.token || input.symbol || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  const option = parseOptionId(id);
  if (!option) return null;
  const { underlying, expiry, strike, side } = option;

  const { getNseOptionChain } = await import("@/lib/nse-option-chain");
  const { withFeedCache } = await import("@/lib/market-rate-limit");

  // Same key the chain routes use, so an open panel has already paid for this.
  const chain = await withFeedCache(
    `nse-oc:${underlying}:${expiry}:s`,
    60_000,
    2 * 60_000,
    () => getNseOptionChain({ symbol: underlying, expiry }),
  );

  if (!chain || chain.expiry !== expiry) {
    throw new Error(`Option contract ${id} is no longer available — select a current expiry`);
  }

  const row = chain.rows.find(r => Math.abs(r.strike - strike) < 0.001);
  const leg = side === "CE" ? row?.ce : row?.pe;
  const price = Number(leg?.ltp);

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(
      `No live price for ${underlying} ${expiry} ${strike} ${side} — the contract is not quoted right now`,
    );
  }
  return price;
}

/** Fetch live LTP for a single instrument (server-side). */
export async function fetchLiveLtp(input: QuoteInput): Promise<number> {
  // Mutual funds price off the AMFI NAV, not the exchange feed. They have no
  // token and no intraday quote, so everything below this point — searchScrip,
  // the live quote path, the 2s cache — is the wrong machinery for them.
  if (isMutualFundExchange(input.exchange)) {
    return fetchMutualFundNav(input.symbol);
  }

  // An option leg is priced from the chain it was picked off, not the cash feed
  // below — no free source quotes a single contract on demand.
  const optionPrice = await optionLegPrice(input);
  if (optionPrice != null) return optionPrice;

  const symbol = normalizePaperSymbol(input.symbol);
  let token = input.token?.trim() || "";
  let exchange = (input.exchange || "NSE").toUpperCase();

  if (!token) {
    const resolved = await resolveToken(symbol, exchange);
    if (!resolved) {
      throw new Error(`Unknown symbol "${input.symbol}" — pick one from search`);
    }
    token = resolved.token;
    exchange = resolved.exchange;
  }

  const cacheKey = `${exchange}:${token}`;
  const hit = quoteCache.get(cacheKey);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) return hit.ltp;

  // Priced off the symbol, not the token: the lookup above is what validates
  // the ticker and settles the exchange, and no credential is involved here.
  const results = await getYahooQuotes([
    { exchange, symboltoken: token, tradingSymbol: symbol },
  ]);
  const ltp = results[0]?.ltp;
  if (ltp == null || !Number.isFinite(ltp) || ltp <= 0) {
    // Nothing is cached on failure — a stale price must never fill an order.
    throw new Error(`Live price unavailable for ${input.symbol}`);
  }

  quoteCache.set(cacheKey, { ltp, at: Date.now() });
  return ltp;
}

/**
 * The key a paper position is stored under.
 *
 * Strips the exchange series suffix ("RELIANCE-EQ" → "RELIANCE") and the Yahoo
 * venue suffix, so the same security does not open two positions depending on
 * which screen the order came from.
 *
 * It used to take everything before the first hyphen, which is the same thing
 * for an equity and destroys a derivative: "OPTIDXNIFTY15-12-2026CE25900.00"
 * became "OPTIDXNIFTY15". The fill price was right — an option leg is priced
 * from the chain before this runs — but the position was filed under a contract
 * that does not exist, so it never revalued and a sell came back "Unknown
 * symbol … pick one from search". You could buy an option and never close it.
 *
 * Only the series suffixes NSE and BSE actually publish are removed now, and
 * only at the end of the symbol.
 */
export function normalizePaperSymbol(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/\.(NS|BO)$/i, "")
    .replace(/-(EQ|BE|BZ|BL|SM|ST|IQ|GB|GS|IV|N[0-9])$/i, "");
}

/**
 * NAV for an AMFI scheme code, used as the fill price.
 *
 * No cache of its own: getMutualFunds() already holds the whole NAVAll feed for
 * six hours, and NAV only changes once per business day, so a second cache
 * would add staleness without saving a request.
 *
 * Schemes whose NAV is missing (merged or wound up, but still listed) are
 * rejected rather than filled at zero.
 */
async function fetchMutualFundNav(code: string): Promise<number> {
  const fund = await getMutualFundByCode(code);
  if (!fund) throw new Error(`Unknown mutual fund scheme "${code}"`);
  const nav = fund.nav;
  if (nav == null || !Number.isFinite(nav) || nav <= 0) {
    throw new Error(`No published NAV for ${fund.name}`);
  }
  return nav;
}
