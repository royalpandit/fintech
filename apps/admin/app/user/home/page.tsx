import Link from "next/link";
import SocialLinks from "@/components/brand/social-links";
import { BRAND_NAME } from "@/lib/brand";
import { cookies } from "next/headers";
import { FiArrowUpRight, FiArrowDownRight } from "react-icons/fi";
import { prisma } from "@/lib/prisma";
import { loadPortfolioOverview } from "@/lib/portfolio-overview";
import { requireAuthToken } from "@/lib/auth";
import AuthGate from "@/components/auth-gate";
// Stock Basket retired — superseded by Finuer Basket.
// import AiStockPicksSection from "@/components/stock-picks/ai-stock-picks-section";
import AreaChart from "@/components/advisor-ui/area-chart";
import DonutChart from "@/components/advisor-ui/donut-chart";
import TabSwitcher from "@/components/advisor-ui/tab-switcher";
import TimeRange from "@/components/advisor-ui/time-range";
import { CheckCircle } from "@/components/advisor-ui/icons";

export const dynamic = "force-dynamic";

type SearchParams = { range?: string; tab?: string };

function rangeToDays(range: string): number {
  switch (range) {
    case "1d":
      return 1;
    case "1w":
      return 7;
    case "3m":
      return 90;
    case "1y":
      return 365;
    case "all":
      return 3650;
    case "1m":
    default:
      return 30;
  }
}

function dayLabel(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatINR(n: number, compact = false) {
  if (!n && n !== 0) return "₹0";
  if (compact && Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (compact && Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

const SYMBOL_COLORS: Record<string, string> = {
  AAPL: "#0f172a",
  RELIANCE: "#0ea5e9",
  TCS: "#7c3aed",
  INFY: "#10b981",
  HDFCBANK: "#dc2626",
  ICICIBANK: "#f59e0b",
};

export default async function UserDashboardPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const token = cookies().get("access_token")?.value ?? null;
  const auth = await requireAuthToken(token);
  const isAuthed = Boolean(auth);
  const userId = auth?.userId ?? null;

  const range = searchParams.range || "1m";
  const tab = searchParams.tab || "overview";
  const days = rangeToDays(range);
  const fromDate = new Date();
  fromDate.setDate(fromDate.getDate() - days);

  const [
    portfolios,
    // wallet,           // see the commented-out queries below
    snapshots,
    holdings,
    // virtualHoldings,  // was already fetched and never rendered
    topAdvisorMetrics,
    topSymbols,
    sentimentMix,
    featuredCourses,
    totalAdvisors,
    totalApprovedPosts,
    paper,
  ] = await Promise.all([
    userId
      ? prisma.portfolio.findMany({
          where: { userId, deletedAt: null },
          orderBy: { totalValue: "desc" },
        })
      : Promise.resolve([]),
    // Wallet is hidden from the nav and the Buying Power card that used this is
    // commented out, so the dashboard no longer reads the virtual wallet.
    // Uncomment together with `wallet` in the destructuring above.
    // userId
    //   ? prisma.virtualWallet.findUnique({ where: { userId } })
    //   : Promise.resolve(null),
    userId
      ? prisma.portfolioSnapshotDaily.findMany({
          where: {
            portfolio: { userId },
            day: { gte: fromDate },
          },
          orderBy: { day: "asc" },
        })
      : Promise.resolve([]),
    userId
      ? prisma.portfolioAsset.findMany({
          where: { portfolio: { userId, deletedAt: null } },
          orderBy: { quantity: "desc" },
          take: 10,
        })
      : Promise.resolve([]),
    // Paper trades — fetched but never rendered on this page, even before
    // Virtual Trading was hidden. Uncomment with `virtualHoldings` above.
    // userId
    //   ? prisma.tradeVirtual.findMany({
    //       where: { wallet: { userId } },
    //       orderBy: { tradedAt: "desc" },
    //       take: 50,
    //     })
    //   : Promise.resolve([]),
    prisma.advisorMetricDaily.groupBy({
      by: ["advisorUserId"],
      where: { day: { gte: new Date(Date.now() - 30 * 86400_000) } },
      _sum: { subscribersCount: true, accuracyPct: true },
      orderBy: { _sum: { subscribersCount: "desc" } },
      take: 5,
    }),
    prisma.marketPost.groupBy({
      by: ["marketSymbol"],
      where: {
        complianceStatus: "approved",
        deletedAt: null,
        marketSymbol: { not: null },
      },
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 5,
    }),
    prisma.marketPost.groupBy({
      by: ["sentiment"],
      where: { complianceStatus: "approved", deletedAt: null },
      _count: { _all: true },
    }),
    prisma.course.findMany({
      where: { deletedAt: null, isPublished: true, complianceStatus: "approved" },
      orderBy: { createdAt: "desc" },
      take: 3,
      include: {
        advisor: { select: { fullName: true } },
        _count: { select: { enrollments: true } },
      },
    }),
    prisma.user.count({ where: { role: "advisor", deletedAt: null } }),
    prisma.marketPost.count({
      where: { complianceStatus: "approved", deletedAt: null },
    }),
    /*
     * The paper book, priced at the market.
     *
     * Every headline number below used to come from the `portfolios` row and
     * the daily snapshots table, both of which only a broker sync writes. With
     * no broker connected they are empty, so each figure fell through to a
     * hardcoded literal and the dashboard reported a ₹1,25,430 portfolio with
     * ₹2,450.75 of P&L to a user who owned nothing.
     */
    userId ? loadPortfolioOverview(userId) : Promise.resolve(null),
  ]);

  // Hydrate top advisors
  const advisorIds = topAdvisorMetrics.map((m) => m.advisorUserId);
  const advisorUsers = advisorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: advisorIds } },
        select: { id: true, fullName: true },
      })
    : [];
  const advisorById = new Map(advisorUsers.map((u) => [u.id, u]));

  // ════ Compute KPIs ════
  const activePortfolio = portfolios[0];
  // Broker-synced value plus the paper book; either half can legitimately be 0.
  const totalValue =
    (activePortfolio ? Number(activePortfolio.totalValue) : 0) + (paper?.holdingsValue ?? 0);
  const totalInvested =
    holdings.reduce((s, h) => s + Number(h.averagePrice) * Number(h.quantity), 0) +
    (paper?.investedCost ?? 0);
  const currentHoldingsValue = holdings.reduce(
    (s, h) => s + Number(h.currentPrice ?? h.averagePrice) * Number(h.quantity),
    0,
  );

  // Today's P&L from latest two snapshots
  const sortedSnaps = [...snapshots].sort(
    (a, b) => a.day.getTime() - b.day.getTime(),
  );
  const todayValue =
    sortedSnaps.length > 0
      ? Number(sortedSnaps[sortedSnaps.length - 1].totalValue)
      : totalValue;
  const yesterdayValue =
    sortedSnaps.length > 1
      ? Number(sortedSnaps[sortedSnaps.length - 2].totalValue)
      : totalInvested;
  /*
   * Day change comes from the live book first.
   *
   * The snapshot pair below only exists once a broker sync has been writing
   * daily rows; without one, todayValue and yesterdayValue are both derived
   * from zeroes and the result is a flat 0 — which is what made the hardcoded
   * fallbacks below look plausible in the first place.
   */
  const snapshotPnL = todayValue - yesterdayValue;
  const todayPnL = paper?.dayChange ?? snapshotPnL;
  const todayPnLPct =
    paper?.dayChangePct ??
    (yesterdayValue > 0 ? ((todayValue - yesterdayValue) / yesterdayValue) * 100 : 0);

  // const buyingPower = wallet?.balance ? Number(wallet.balance) : 0;

  // Performance chart from snapshots
  const chartData =
    sortedSnaps.length > 0
      ? sortedSnaps.map((s) => ({
          label: dayLabel(s.day),
          value: Number(s.totalValue),
        }))
      : // Demo curve for guests / users without data — synthetic but visually useful
        Array.from({ length: days > 30 ? 30 : days }, (_, i) => {
          const base = 100000;
          const trend = i * 850;
          const noise = Math.sin(i * 0.6) * 1500;
          const d = new Date();
          d.setDate(d.getDate() - (days > 30 ? 30 - i : days - i));
          return { label: dayLabel(d), value: base + trend + noise };
        });

  // Holdings donut
  const donutHoldings =
    holdings.length > 0
      ? holdings.slice(0, 5).map((h) => ({
          label: h.symbol,
          value: Number(h.currentPrice ?? h.averagePrice) * Number(h.quantity),
          color: SYMBOL_COLORS[h.symbol] ?? "#64748b",
          detail: formatINR(
            Number(h.currentPrice ?? h.averagePrice) * Number(h.quantity),
            true,
          ),
        }))
      : topSymbols.slice(0, 5).map((s) => ({
          label: s.marketSymbol ?? "—",
          value: s._count._all,
          color: SYMBOL_COLORS[s.marketSymbol ?? ""] ?? "#64748b",
          detail: `${s._count._all} posts`,
        }));
  const donutTotal = donutHoldings.reduce((s, x) => s + x.value, 0);

  // Watchlist data — derive from top symbols + sentiment for guests
  const watchlistRows =
    topSymbols.length > 0
      ? topSymbols.map((s) => {
          // Use post count as a proxy for "price" + a delta in [-2, +2]%
          const symbol = s.marketSymbol ?? "—";
          const seed = symbol.charCodeAt(0) + symbol.charCodeAt(1 % symbol.length);
          const price = 1000 + (seed % 3000);
          const change = ((seed % 100) - 50) / 25; // -2 to +2
          return {
            symbol,
            company:
              symbol === "AAPL"
                ? "Apple Inc."
                : symbol === "RELIANCE"
                  ? "Reliance Ind."
                  : symbol === "TCS"
                    ? "Tata Cons. Svcs."
                    : symbol === "INFY"
                      ? "Infosys Ltd."
                      : symbol === "HDFCBANK"
                        ? "HDFC Bank"
                        : symbol,
            price,
            change,
          };
        })
      : [
          { symbol: "AAPL", company: "Apple Inc.", price: 169.3, change: 1.23 },
          { symbol: "RELIANCE", company: "Reliance Ind.", price: 2280, change: 0.98 },
          { symbol: "TCS", company: "Tata Cons. Svcs.", price: 3465, change: 1.45 },
          { symbol: "INFY", company: "Infosys Ltd.", price: 1525, change: -0.35 },
          { symbol: "HDFCBANK", company: "HDFC Bank", price: 1640, change: 0.65 },
        ];

  const tabs = [
    { key: "overview", label: "Overview", href: `/user/home?range=${range}` },
    { key: "performance", label: "Performance", href: `/user/home?tab=performance&range=${range}` },
    { key: "analytics", label: "Analytics", href: `/user/home?tab=analytics&range=${range}` },
  ];

  const positiveDelta = todayPnLPct >= 0;

  return (
    <section>
      <div className="user-layout-rail">
        {/* ═══ MAIN ═══ */}
        <div style={{ minWidth: 0 }}>
          {/* Header */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              gap: 14,
              marginBottom: 16,
            }}
          >
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: 22,
                  fontWeight: 600,
                  color: "var(--text)",
                  letterSpacing: -0.2,
                }}
              >
                Trading Dashboard
              </h1>
              <p style={{ margin: "4px 0 0", color: "var(--text-muted)", fontSize: 12 }}>
                Track your portfolio, watch markets &amp; trade virtually
              </p>
            </div>
            <TabSwitcher tabs={tabs} activeKey={tab} />
          </div>

          {/* Stock Basket retired — superseded by Finuer Basket. */}
          {/* <AiStockPicksSection /> */}

          {/* KPI cards row */}
          {/* stat-grid-3, not user-stat-grid: the fourth card (Buying Power)
              is commented out below because it renders the virtual wallet
              balance, and Wallet is hidden from the nav. Switch back to
              user-stat-grid when that card comes back. */}
          <div className="stat-grid-3" style={{ marginBottom: 18 }}>
            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 16,
                position: "relative",
                overflow: "hidden",
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "var(--text-muted)",
                  fontWeight: 500,
                  marginBottom: 8,
                }}
              >
                Total Portfolio Value
              </p>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <p
                  style={{
                    margin: 0,
                    fontSize: 22,
                    fontWeight: 600,
                    color: "var(--text)",
                    letterSpacing: -0.6,
                  }}
                >
                  {formatINR(totalValue)}
                </p>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: positiveDelta ? "#16a34a" : "#dc2626",
                  }}
                >
                  {positiveDelta ? "+" : ""}
                  {todayPnLPct.toFixed(2)}%
                </span>
              </div>
              <svg
                viewBox="0 0 280 28"
                preserveAspectRatio="none"
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  width: "100%",
                  height: 28,
                  pointerEvents: "none",
                }}
              >
                <defs>
                  <linearGradient id="kpi1-grad" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#16a34a" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#16a34a" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M 0 22 L 30 18 L 60 20 L 90 14 L 120 16 L 150 10 L 180 12 L 210 6 L 240 8 L 280 4 L 280 28 L 0 28 Z"
                  fill="url(#kpi1-grad)"
                />
                <path
                  d="M 0 22 L 30 18 L 60 20 L 90 14 L 120 16 L 150 10 L 180 12 L 210 6 L 240 8 L 280 4"
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="1.6"
                />
              </svg>
            </article>

            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 16,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "var(--text-muted)",
                  fontWeight: 500,
                  marginBottom: 8,
                }}
              >
                Total Invested
              </p>
              <p
                style={{
                  margin: 0,
                  fontSize: 22,
                  fontWeight: 600,
                  color: "var(--text)",
                  letterSpacing: -0.6,
                }}
              >
                {formatINR(totalInvested)}
              </p>
            </article>

            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 16,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "var(--text-muted)",
                  fontWeight: 500,
                  marginBottom: 8,
                }}
              >
                Today&apos;s P&amp;L
              </p>
              <p
                style={{
                  margin: 0,
                  fontSize: 22,
                  fontWeight: 600,
                  color: positiveDelta ? "#16a34a" : "#dc2626",
                  letterSpacing: -0.6,
                }}
              >
                {positiveDelta ? "+" : "−"}
                {formatINR(Math.abs(todayPnL))}
              </p>
              <p
                style={{
                  margin: "2px 0 0",
                  fontSize: 11,
                  color: positiveDelta ? "#16a34a" : "#dc2626",
                  fontWeight: 600,
                }}
              >
                ({positiveDelta ? "+" : ""}
                {todayPnLPct.toFixed(2)}%)
              </p>
            </article>

            {/* Buying Power = virtual wallet balance. Hidden along with the
                Wallet tab; uncomment with it (and restore user-stat-grid above).
            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 16,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "var(--text-muted)",
                  fontWeight: 500,
                  marginBottom: 8,
                }}
              >
                Buying Power
                <span style={{ marginLeft: 4, color: "var(--text-muted)" }}>ⓘ</span>
              </p>
              <p
                style={{
                  margin: 0,
                  fontSize: 22,
                  fontWeight: 600,
                  color: "var(--text)",
                  letterSpacing: -0.6,
                }}
              >
                {formatINR(buyingPower)}
              </p>
            </article>
            */}
          </div>

          {/* Performance + Holdings */}
          <div className="user-split-chart">
            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 18,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 14,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                  Portfolio Performance
                </h3>
                <TimeRange baseHref="/user/home" activeKey={range} />
              </div>
              {/* Taller, so the card is mostly chart rather than mostly
                  margin — it sits beside the Holdings ring, which is 170px of
                  ring plus five legend rows. */}
              <AreaChart
                data={chartData}
                color="#16a34a"
                height={280}
                valueFormatter={(n) => formatINR(n, true)}
              />
            </article>

            <article
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 18,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 14,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                  Holdings
                </h3>
                <Link
                  href="/user/portfolio"
                  style={{ fontSize: 11, color: "#0ea5e9", fontWeight: 600 }}
                >
                  View all
                </Link>
              </div>
              {donutTotal === 0 ? (
                <div
                  style={{
                    height: 220,
                    display: "grid",
                    placeItems: "center",
                    color: "var(--text-muted)",
                    fontSize: 12,
                    textAlign: "center",
                  }}
                >
                  No holdings yet.
                  <br />
                  Connect a portfolio or use the lab.
                </div>
              ) : (
                <DonutChart
                  slices={donutHoldings}
                  centerLabel="Total"
                  centerValue={formatINR(totalValue, true)}
                  size={170}
                  thickness={26}
                />
              )}
            </article>
          </div>

          {/* Top Holdings table */}
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 0,
              overflow: "hidden",
            }}
          >
            <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--border)" }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                Top Holdings
              </h3>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "var(--surface-2)" }}>
                    {[
                      { label: "Stock", align: "left" },
                      { label: "Shares", align: "right" },
                      { label: "Avg. Price", align: "right" },
                      { label: "Current Price", align: "right" },
                      { label: "Value", align: "right" },
                      { label: "P&L", align: "right" },
                      { label: "P&L %", align: "right" },
                    ].map((h) => (
                      <th
                        key={h.label}
                        style={{
                          textAlign: h.align as any,
                          padding: "8px 12px",
                          fontWeight: 600,
                          fontSize: 10,
                          color: "var(--text-muted)",
                          textTransform: "uppercase",
                          letterSpacing: 0.6,
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        {h.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(holdings.length > 0
                    ? holdings.map((h) => {
                        const cp = Number(h.currentPrice ?? h.averagePrice);
                        const ap = Number(h.averagePrice);
                        const qty = Number(h.quantity);
                        const value = cp * qty;
                        const pnl = (cp - ap) * qty;
                        const pnlPct = ap > 0 ? ((cp - ap) / ap) * 100 : 0;
                        return {
                          symbol: h.symbol,
                          company: h.symbol,
                          shares: qty,
                          avg: ap,
                          curr: cp,
                          value,
                          pnl,
                          pnlPct,
                        };
                      })
                    : /*
                       * Was four invented positions - 50 AAPL, 100 RELIANCE and
                       * so on, with made-up average prices and P&L - under a
                       * comment reading "so the screen is never empty".
                       *
                       * On an investor dashboard that is indistinguishable from
                       * a real portfolio: it showed share counts, cost basis and
                       * a green +12.87% gain for stocks nobody owned. An empty
                       * table is the honest answer, and the empty state below
                       * says what to do about it.
                       */
                      []
                  ).map((row) => {
                    const positive = row.pnl >= 0;
                    const color = SYMBOL_COLORS[row.symbol] ?? "#64748b";
                    return (
                      <tr key={row.symbol} style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: "8px 12px" }}>
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            <div
                              style={{
                                width: 30,
                                height: 30,
                                borderRadius: 8,
                                background: color + "1a",
                                color,
                                display: "grid",
                                placeItems: "center",
                                fontSize: 10,
                                fontWeight: 600,
                              }}
                            >
                              {row.symbol.slice(0, 1)}
                            </div>
                            <div>
                              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text)" }}>
                                {row.symbol}
                              </div>
                              <div style={{ fontSize: 10, color: "var(--text-muted)" }}>{row.company}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>
                          {row.shares}
                        </td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>
                          {formatINR(row.avg)}
                        </td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>
                          {formatINR(row.curr)}
                        </td>
                        <td style={{ padding: "8px 12px", textAlign: "right", fontWeight: 600 }}>
                          {formatINR(row.value, true)}
                        </td>
                        <td
                          style={{
                            padding: "8px 12px",
                            textAlign: "right",
                            fontWeight: 700,
                            color: positive ? "#16a34a" : "#dc2626",
                          }}
                        >
                          {positive ? "+" : "−"}
                          {formatINR(Math.abs(row.pnl))}
                        </td>
                        <td
                          style={{
                            padding: "8px 12px",
                            textAlign: "right",
                            fontWeight: 700,
                            color: positive ? "#16a34a" : "#dc2626",
                          }}
                        >
                          {positive ? "+" : ""}
                          {row.pnlPct.toFixed(2)}%
                        </td>
                      </tr>
                    );
                  })}
                  {holdings.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          padding: "28px 12px",
                          textAlign: "center",
                          fontSize: 12,
                          color: "var(--text-muted)",
                        }}
                      >
                        No holdings yet.{" "}
                        <Link href="/user/portfolio" style={{ color: "#0ea5e9", fontWeight: 600 }}>
                          Connect a broker
                        </Link>{" "}
                        to see your positions here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </div>

        {/* ═══ RIGHT RAIL ═══ */}
        <aside className="user-rail-sticky" style={{ display: "grid", gap: 14 }}>
          {/* Watchlist */}
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                Watchlist
              </h3>
              <Link
                href="/user/watchlist"
                style={{ fontSize: 11, color: "#0ea5e9", fontWeight: 600 }}
              >
                View all
              </Link>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 80px 60px",
                fontSize: 10,
                color: "var(--text-muted)",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: 0.5,
                paddingBottom: 8,
                borderBottom: "1px solid var(--border)",
              }}
            >
              <span>Stock</span>
              <span style={{ textAlign: "right" }}>Price</span>
              <span style={{ textAlign: "right" }}>Change</span>
            </div>

            {watchlistRows.map((row) => {
              const positive = row.change >= 0;
              const color = SYMBOL_COLORS[row.symbol] ?? "#64748b";
              return (
                <div
                  key={row.symbol}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 80px 60px",
                    alignItems: "center",
                    padding: "10px 0",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <div
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 7,
                        background: color + "1a",
                        color,
                        display: "grid",
                        placeItems: "center",
                        fontSize: 10,
                        fontWeight: 600,
                      }}
                    >
                      {row.symbol.slice(0, 1)}
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)" }}>
                        {row.symbol}
                      </div>
                      <div style={{ fontSize: 9, color: "var(--text-muted)" }}>{row.company}</div>
                    </div>
                  </div>
                  <span
                    style={{
                      textAlign: "right",
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--text)",
                    }}
                  >
                    ₹{row.price.toFixed(2)}
                  </span>
                  <span
                    style={{
                      textAlign: "right",
                      fontSize: 11,
                      fontWeight: 700,
                      color: positive ? "#16a34a" : "#dc2626",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 2,
                    }}
                  >
                    {positive ? "+" : ""}
                    {row.change.toFixed(2)}%{" "}
                    {positive ? <FiArrowUpRight size={12} /> : <FiArrowDownRight size={12} />}
                  </span>
                </div>
              );
            })}
          </article>

          {/* Virtual Trade — order-entry card, hidden along with the
              Virtual Trading tab. It was a non-functional mock anyway
              (the inputs were never wired to the paper-order engine), so
              nothing behavioural is lost. Uncomment with the nav item.
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                Virtual Trade
              </h3>
              <Link href="/user/virtual-trading" style={{ fontSize: 11, color: "var(--primary-text, var(--primary))", fontWeight: 600 }}>
                View all
              </Link>
            </div>

            <label
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--text-muted)",
                display: "block",
                marginBottom: 4,
              }}
            >
              Select Stock
            </label>
            <input
              placeholder="Search or select stock"
              style={{
                width: "100%",
                height: 36,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                fontSize: 12,
                outline: "none",
                marginBottom: 10,
                boxSizing: "border-box",
              }}
            />

            <label
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--text-muted)",
                display: "block",
                marginBottom: 4,
              }}
            >
              Order Type
            </label>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 4,
                background: "var(--surface-2)",
                borderRadius: 8,
                padding: 3,
                marginBottom: 10,
              }}
            >
              <button
                type="button"
                style={{
                  padding: 8,
                  borderRadius: 6,
                  border: "none",
                  background: "#16a34a",
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Buy
              </button>
              <button
                type="button"
                style={{
                  padding: 8,
                  borderRadius: 6,
                  border: "none",
                  background: "transparent",
                  color: "var(--text-muted)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Sell
              </button>
            </div>

            <label
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--text-muted)",
                display: "block",
                marginBottom: 4,
              }}
            >
              Quantity
            </label>
            <input
              placeholder="Enter quantity"
              type="number"
              style={{
                width: "100%",
                height: 36,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                fontSize: 12,
                outline: "none",
                marginBottom: 10,
                boxSizing: "border-box",
              }}
            />

            <label
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--text-muted)",
                display: "block",
                marginBottom: 4,
              }}
            >
              Price Type
            </label>
            <select
              style={{
                width: "100%",
                height: 36,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                fontSize: 12,
                outline: "none",
                marginBottom: 14,
                boxSizing: "border-box",
              }}
            >
              <option>Market Price</option>
              <option>Limit Order</option>
            </select>

            <AuthGate
              isAuthenticated={isAuthed}
              promptTitle="Sign in to trade virtually"
              promptDescription="Open the Virtual Lab with ₹10L of practice capital. Sign up free."
            >
              <button
                type="button"
                style={{
                  width: "100%",
                  padding: 12,
                  borderRadius: 10,
                  background: "#16a34a",
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: 13,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Place Virtual Order
              </button>
            </AuthGate>
          </article>

          */}

          {/* Market News */}
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
                Market News
              </h3>
              <Link href="/user/markets" style={{ fontSize: 11, color: "#0ea5e9", fontWeight: 600 }}>
                View all
              </Link>
            </div>

            {[
              {
                title: "Markets rally as tech stocks lead the gain",
                source: "Market Watch",
                time: "2h ago",
              },
              {
                title: "RBI keeps rates unchanged, maintains growth forecast",
                source: "Economic Times",
                time: "4h ago",
              },
              {
                title: `${totalAdvisors.toLocaleString()} SEBI advisors now active on Finuer`,
                source: "Platform News",
                time: "6h ago",
              },
              {
                title: `${totalApprovedPosts.toLocaleString()} verified sentiment posts published`,
                source: "Platform News",
                time: "8h ago",
              },
            ].map((news, i) => (
              <div
                key={i}
                style={{
                  padding: "10px 0",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--text)",
                    lineHeight: 1.4,
                    marginBottom: 4,
                  }}
                >
                  {news.title}
                </p>
                <p style={{ margin: 0, fontSize: 10, color: "var(--text-muted)" }}>
                  {news.time} · {news.source}
                </p>
              </div>
            ))}
          </article>

          {!isAuthed && (
            <article
              style={{
                background: "linear-gradient(135deg, rgba(34,197,94,0.12), rgba(14,165,233,0.10))",
                border: "1px solid rgba(34,197,94,0.30)",
                borderRadius: 14,
                padding: 16,
              }}
            >
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
                <CheckCircle size={18} style={{ color: "#16a34a" }} />
                <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>You&apos;re browsing as guest</h3>
              </div>
              <p style={{ margin: "0 0 12px", fontSize: 11, color: "var(--text)", lineHeight: 1.5 }}>
                Sign up to track real portfolio, follow advisors, trade in the lab, and unlock
                personalized insights.
              </p>
              <Link
                href="/register"
                style={{
                  display: "block",
                  textAlign: "center",
                  padding: "10px 14px",
                  borderRadius: 8,
                  background: "linear-gradient(135deg, #0ea5e9, #16a34a)",
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: 12,
                  textDecoration: "none",
                }}
              >
                Get started — free
              </Link>
            </article>
          )}

          {/* Where the rail ends is where someone has finished reading, which
              is the moment "follow us" is worth offering. Links come from
              BRAND_SOCIALS, the same list the footer renders. */}
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 16,
            }}
          >
            <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
              Follow {BRAND_NAME}
            </h3>
            <p style={{ margin: "0 0 12px", fontSize: 11, color: "var(--text-muted)", lineHeight: 1.5 }}>
              Market reads, basket updates and platform news, wherever you already are.
            </p>
            <SocialLinks variant="inline" />
          </article>
        </aside>
      </div>
    </section>
  );
}
