import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { serializeBenchmark } from "@/lib/finuer-basket";
import { finuerBasketRepository } from "@/lib/finuer-basket-repository";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/benchmarks
 *
 * No market filter any more: a benchmark is an index, not a child of a market,
 * so every basket may pick any of them.
 */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

  const benchmarks = await finuerBasketRepository.listBenchmarks();
  return NextResponse.json({ ok: true, data: benchmarks.map(serializeBenchmark) });
}

/** POST /api/v1/admin/benchmarks */
export async function POST(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

  const body = await req.json();
  const name = String(body.name ?? "").trim();
  const symbol = body.symbol == null ? null : String(body.symbol).trim();
  const exchange = body.exchange == null ? null : String(body.exchange).trim();
  if (!name) return NextResponse.json({ ok: false, error: "name is required" }, { status: 400 });

  try {
    const benchmark = await finuerBasketRepository.createBenchmark(name, symbol, exchange);
    return NextResponse.json({ ok: true, data: serializeBenchmark(benchmark) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to create benchmark";
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
