import "server-only";
import { getYahooQuotes } from "@/lib/yahoo-quote";

/**
 * Checks that can be made against a real source at sign-up, as opposed to a
 * format check on the string someone typed.
 *
 * Only one is possible today without a regulator feed: a listed company's
 * ticker, because an exchange ticker either prices or it does not. SEBI's
 * register, AMFI's ARN list and the MCA's company index have no public API
 * between them, so INA/INH/INP/INZ, ARN and CIN stay on format plus the
 * admin's review.
 */

export type TickerCheck = "matched" | "not_found" | "unavailable";

/**
 * Does this ticker trade on this exchange?
 *
 * The suffix is what makes the answer exchange-specific: RELIANCE.NS and
 * RELIANCE.BO are separate listings to the feed, so a company claiming an NSE
 * ticker is checked on NSE and not merely "somewhere".
 *
 * Not the scrip master, which would otherwise be the natural source: it is a
 * 34.7 MB download behind a 20-hour cache, and a cold process would make a
 * registration wait the better part of a minute for it. This is one small
 * request.
 *
 * "unavailable" is deliberately distinct from "not_found". A feed that is down
 * is not evidence against an applicant, and must not reject one — that case
 * falls through to the manual review every professional already goes through.
 */
export async function verifyExchangeTicker(
  exchange: string,
  ticker: string,
): Promise<TickerCheck> {
  const symbol = ticker.trim().toUpperCase();
  const exch = exchange.trim().toUpperCase();
  if (!symbol || (exch !== "NSE" && exch !== "BSE")) return "unavailable";

  try {
    const quotes = await getYahooQuotes([
      { exchange: exch, symboltoken: "", tradingSymbol: symbol },
    ]);
    const ltp = Number(quotes[0]?.ltp);
    return Number.isFinite(ltp) && ltp > 0 ? "matched" : "not_found";
  } catch {
    /*
     * getYahooQuotes throws when nothing usable came back, which covers both a
     * ticker that does not exist and a feed that is unreachable. The two are
     * told apart by a second look: a reachable feed answers for a known symbol.
     */
    try {
      const control = await getYahooQuotes([
        { exchange: exch, symboltoken: "", tradingSymbol: exch === "BSE" ? "RELIANCE" : "RELIANCE" },
      ]);
      return Number(control[0]?.ltp) > 0 ? "not_found" : "unavailable";
    } catch {
      return "unavailable";
    }
  }
}
