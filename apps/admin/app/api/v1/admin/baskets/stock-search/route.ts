import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { getYahooQuotes, searchYahooEquities } from "@/lib/yahoo-quote";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/baskets/stock-search?q=tata
 *
 * Stocks for the basket builder, from the feed the basket's returns are
 * computed on.
 *
 * The builder used to search the Angel scrip master, which lists instruments
 * this app can quote but not necessarily ones Yahoo carries a daily series for
 * — and the series is what every basket number is built from. A holding picked
 * from the other list could price at nothing: dropped from each day of the
 * comparison, with the basket quietly reporting on the remaining weights.
 *
 * The live price comes back with each result so the person choosing sees the
 * number the basket will start from, not just a name.
 */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

  const matches = await searchYahooEquities(req.nextUrl.searchParams.get("q") ?? "");
  if (!matches.length) return NextResponse.json({ ok: true, data: [] });

  // Priced in one pass. A result with no price still shows — it is a real
  // listing — but the builder marks it, because that is the one that would
  // contribute nothing to the basket.
  const prices = new Map<string, number>();
  try {
    const quotes = await getYahooQuotes(
      matches.map((m) => ({ exchange: m.exchange, symboltoken: "", tradingSymbol: m.symbol })),
    );
    for (const q of quotes) {
      const ltp = Number(q.ltp);
      if (Number.isFinite(ltp) && ltp > 0) prices.set(q.tradingSymbol.toUpperCase(), ltp);
    }
  } catch {
    // Search is still useful without prices.
  }

  return NextResponse.json({
    ok: true,
    // Same shape the builder already renders, plus the price.
    data: matches.map((m) => ({
      tradingSymbol: m.symbol,
      symbolName: m.name,
      exchange: m.exchange,
      price: prices.get(m.symbol.toUpperCase()) ?? null,
    })),
  });
}
