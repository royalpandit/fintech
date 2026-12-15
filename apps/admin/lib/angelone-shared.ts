/**
 * Client-safe Angel One helpers (no Node / SmartAPI imports).
 * Use this from `"use client"` components instead of `@/lib/angelone`.
 */

import {
  isEquityInstrument,
  isFutureInstrument,
  isIndexInstrument,
  isOptionInstrument,
} from "@/lib/instrument-type";

/**
 * Which exchange segment an instrument's data lives in.
 *
 * Two bugs lived in the old version of this, and both pointed at RELIANCE.
 *
 * An option leg was recognised with a bare `endsWith("CE")`, which is also true
 * of RELIANCE — and of ACE, and of every other ticker ending in those two
 * letters. India's largest stock resolved to NFO, so the candle route answered
 * "no free feed publishes option or futures candles" and its chart never drew.
 * A contract is "<BASE>-<expiry>-<strike>-CE|PE", so the separator is part of
 * the test; `optionUnderlyingKey` below already learned this the same way.
 *
 * The equity guard that would have caught it first compared
 * `instrumentType === "EQ"`, the Angel One spelling. The feed is Dhan now and
 * says "EQUITY", so the guard stopped matching when the provider changed and
 * the symbol heuristics below it started deciding everything. That is what
 * lib/instrument-type.ts exists to prevent, so this now asks it.
 */
export function resolveMarketExchange(input: {
  exchange: string;
  symboltoken: string;
  tradingSymbol?: string;
  instrumentType?: string;
}): string {
  const sym = (input.tradingSymbol ?? "").toUpperCase();
  const exch = (input.exchange ?? "NSE").toUpperCase();
  const isBse = () => exch === "BSE" || input.symboltoken === "51" || sym.includes("SENSEX");

  // Dhan indices use IDX_I exchange — pass through directly
  if (exch === "IDX_I" || isIndexInstrument(input.instrumentType)) return exch || "IDX_I";
  if (sym.endsWith("-EQ") || sym.endsWith("-BE") || isEquityInstrument(input.instrumentType)) {
    return isBse() ? "BSE" : "NSE";
  }
  /*
   * Derivative segments, which follow the underlying: a SENSEX contract is BFO.
   *
   * Both symbol conventions in this codebase have to pass. Dhan hyphenates
   * ("RELIANCE-26Dec2026-1300-CE") and the exchange feeds run it together
   * ("RELIANCE25AUG1300CE"), so a leg is recognised by what sits in front of
   * the CE/PE: a separator or a digit from the strike. A plain ticker has a
   * letter there, which is how RELIANCE and ACE stay equities.
   */
  if (/(?:[-\s]|\d)(?:CE|PE)$/.test(sym) || isOptionInstrument(input.instrumentType)) {
    return isBse() ? "BFO" : "NFO";
  }
  // No cash-market ticker contains "FUT", so the loose test is safe here.
  if (sym.includes("FUT") || isFutureInstrument(input.instrumentType)) {
    return isBse() ? "BFO" : "NFO";
  }
  if (isBse()) return "BSE";
  if (exch === "MCX" || exch === "NCDEX") return exch;
  return "NSE";
}

export function optionChainExchange(underlying: string): string {
  return underlying.toUpperCase() === "SENSEX" ? "BFO" : "NFO";
}

export function optionUnderlyingKey(tradingSymbol: string, display: string): string | null {
  const sym = tradingSymbol.toUpperCase();
  const name = display.toUpperCase();
  // An option contract is "<BASE>-<Expiry>-<Strike>-CE|PE", so the separator is
  // part of the test. A bare endsWith("CE") also matched RELIAN-CE — the whole
  // reason the option chain refused to open on RELIANCE while working fine on
  // RELIANCE-Sep2026-FUT, which reduces to the same underlying.
  if (/[-\s](CE|PE)$/.test(sym)) return null;
  if (name.includes("BANK") && (name.includes("NIFTY") || sym.includes("BANKNIFTY"))) return "BANKNIFTY";
  if (name.includes("NIFTY 50") || sym === "NIFTY 50" || sym === "NIFTY") return "NIFTY";
  if (name.includes("SENSEX") || sym.includes("SENSEX")) return "SENSEX";
  if (sym.endsWith("-EQ")) return sym.replace(/-EQ$/, "");
  return sym.split("-")[0] || null;
}

export function formatExpiryLabel(code: string): string {
  const m = code.match(/^(\d{2})([A-Z]{3})(\d{2})$/);
  if (!m) return code;
  return `${m[1]} ${m[2]} 20${m[3]}`;
}

export const MARKET_INSTRUMENTS = [
  { symbol: "NIFTY 50",   token: "13",    exchange: "IDX_I" },
  { symbol: "SENSEX",     token: "51",    exchange: "IDX_I" },
  { symbol: "NIFTY BANK", token: "25",    exchange: "IDX_I" },
  { symbol: "RELIANCE",   token: "2885",  exchange: "NSE" },
  { symbol: "TCS",        token: "11536", exchange: "NSE" },
  { symbol: "HDFCBANK",   token: "1333",  exchange: "NSE" },
  { symbol: "INFY",       token: "1594",  exchange: "NSE" },
  { symbol: "ICICIBANK",  token: "4963",  exchange: "NSE" },
  { symbol: "WIPRO",      token: "3787",  exchange: "NSE" },
  { symbol: "SBIN",       token: "3045",  exchange: "NSE" },
  { symbol: "BAJFINANCE", token: "317",   exchange: "NSE" },
  { symbol: "BHARTIARTL", token: "10604", exchange: "NSE" },
  { symbol: "LT",         token: "11483", exchange: "NSE" },
] as const;

export type KnownSymbol = (typeof MARKET_INSTRUMENTS)[number]["symbol"];
