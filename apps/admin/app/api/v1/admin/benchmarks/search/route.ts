import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { searchYahooIndices } from "@/lib/yahoo-quote";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/benchmarks/search?q=nifty
 *
 * Indices from the feed itself, so a benchmark is chosen rather than typed.
 * Both halves used to be hand-entered — a name and a ticker — and a mistyped
 * ticker is indistinguishable from a correct one until every basket on it shows
 * an empty index column.
 */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

  const q = req.nextUrl.searchParams.get("q") ?? "";
  const results = await searchYahooIndices(q);
  return NextResponse.json({ ok: true, data: results });
}
