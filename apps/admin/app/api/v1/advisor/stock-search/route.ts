import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { getYahooQuotes, searchYahooEquities } from "@/lib/yahoo-quote";

export const dynamic = "force-dynamic";

/** GET /api/v1/advisor/stock-search?q=hdfc — same priced list the basket builder uses. */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["advisor", "admin", "super_admin"]);
  if (!auth) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

  const matches = await searchYahooEquities(req.nextUrl.searchParams.get("q") ?? "");
  if (!matches.length) return NextResponse.json({ ok: true, data: [] });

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
    // Results still list; rows without a price are marked and cannot be posted.
  }

  return NextResponse.json({
    ok: true,
    data: matches.map((m) => ({
      tradingSymbol: m.symbol,
      symbolName: m.name,
      exchange: m.exchange,
      price: prices.get(m.symbol.toUpperCase()) ?? null,
    })),
  });
}
