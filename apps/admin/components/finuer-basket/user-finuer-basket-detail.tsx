"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import FinuerBasketCard, { type FinuerBasketCardData } from "@/components/finuer-basket/finuer-basket-card";
import BasketActions from "@/components/finuer-basket/basket-actions";
import { formatReturnPct, type FinuerBasketTimePeriod } from "@/lib/finuer-basket";
import { UserPageBackLink, UserPageSection } from "@/components/user/user-page-layout";
import BasketReturnChart, { type DailyReturnPoint } from "@/components/finuer-basket/basket-return-chart";

type Stock = {
  id: number;
  symbol: string;
  stockName: string;
  exchange: string;
  weightPct: number | null;
  cmp: number | null;
  /** The close this holding entered the basket at — the baseline for its return. */
  entryPrice: number | null;
  returnPct: number | null;
};

type RebalanceEvent = {
  id: number;
  action: string;
  symbol: string;
  stockName: string | null;
  oldWeight: number | null;
  newWeight: number | null;
  reason: string | null;
  createdAt: string;
};

type PerformanceDetail = FinuerBasketCardData["performance"] & {
  benchmarkOneMonth: number | null;
  benchmarkThreeMonth: number | null;
  benchmarkSixMonth: number | null;
  benchmarkOneYear: number | null;
  benchmarkThreeYear: number | null;
  benchmarkFiveYear: number | null;
  benchmarkSinceLaunch: number | null;
  /** Basket minus benchmark since inception, in percentage points. */
  cumulativeExcess: number | null;
};

type BasketDetail = Omit<FinuerBasketCardData, "performance"> & {
  methodology?: string | null;
  lastRebalancedAt?: string | null;
  updatedAt?: string;
  locked?: boolean;
  stocks: Stock[];
  rebalanceEvents?: RebalanceEvent[];
  /** One row per session since creation; absent on a locked premium basket. */
  dailyReturns?: DailyReturnPoint[];
  createdAt?: string;
  performance: PerformanceDetail;
};

const TABS = ["overview", "holdings", "rebalance", "performance", "compare"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  holdings: "Holdings",
  rebalance: "Rebalance History",
  performance: "Performance",
  compare: "Compare",
};

const PERIODS: { key: FinuerBasketTimePeriod; label: string }[] = [
  { key: "1_month", label: "1M" },
  { key: "3_months", label: "3M" },
  { key: "6_months", label: "6M" },
  { key: "1_year", label: "1Y" },
  { key: "3_years", label: "3Y" },
  { key: "5_years", label: "5Y" },
  // "Since launch" is measured from the basket's creation date, which is what
  // the label now says — it used to read as the holdings' own history.
  { key: "since_launch", label: "Since creation" },
];

function actionLabel(action: string) {
  if (action === "add") return "Added";
  if (action === "remove") return "Removed";
  if (action === "increase_weight") return "Weight increased";
  if (action === "decrease_weight") return "Weight decreased";
  return action;
}

export default function UserFinuerBasketDetailClient() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  const timePeriod = (searchParams.get("time_period") as FinuerBasketTimePeriod) || "1_year";
  const initialTab = (searchParams.get("tab") as Tab) || "overview";

  const [basket, setBasket] = useState<BasketDetail | null>(null);
  // The name of the plan that unlocks premium baskets, as the admin set it.
  const [proLabel, setProLabel] = useState("Finuer Pro");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>(TABS.includes(initialTab) ? initialTab : "overview");

  useEffect(() => {
    async function load() {
      setLoading(true);
      const r = await fetch(`/api/v1/baskets/${id}?time_period=${timePeriod}`);
      const j = await r.json();
      if (j.ok) {
        setBasket(j.data);
        if (j.meta?.proPlanLabel) setProLabel(j.meta.proPlanLabel);
      }
      setLoading(false);
    }
    load();
  }, [id, timePeriod]);

  if (loading) {
    return (
      <UserPageSection>
        <div style={{ display: "grid", gap: 16 }}>
          <div className="skel" style={{ height: 92, borderRadius: 16 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="skel" style={{ height: 78, borderRadius: 12 }} />
            ))}
          </div>
          <div className="skel" style={{ height: 260, borderRadius: 16 }} />
        </div>
      </UserPageSection>
    );
  }

  if (!basket) {
    return (
      <UserPageSection>
        <UserPageBackLink href="/user/finuer-basket">Back to Finuer Basket</UserPageBackLink>
        <p style={{ marginTop: 16 }}>Basket not found.</p>
      </UserPageSection>
    );
  }

  const p = basket.performance;
  const totalWeight = (basket.stocks ?? []).reduce((s, x) => s + (x.weightPct ?? 0), 0);
  const isLocked = Boolean(basket.locked);

  return (
    <UserPageSection>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <UserPageBackLink href="/user/finuer-basket">Back to Finuer Basket</UserPageBackLink>
        {!isLocked ? <BasketActions basketId={basket.id} /> : null}
      </div>

      <div style={{ marginTop: 12, marginBottom: 16 }}>
        <FinuerBasketCard
          basket={basket}
          timePeriod={timePeriod}
          linkable={false}
          variant="compact"
          proLabel={proLabel}
        />
      </div>

      {isLocked ? (
        <div className="user-page-card" style={{ padding: 24, textAlign: "center" }}>
          <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 16 }}>{proLabel} required</p>
          <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-muted)" }}>
            Holdings, methodology, and full performance for this premium basket are available on{" "}
            {proLabel}.
          </p>
          <a
            href="/user/subscriptions#finuer-pro"
            style={{
              display: "inline-block",
              padding: "10px 16px",
              borderRadius: 8,
              background: "var(--brand-primary, #10b981)",
              color: "#fff",
              fontWeight: 600,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            View Pro plans
          </a>
        </div>
      ) : null}

      {!isLocked ? (
      <>
      <nav
        style={{
          display: "flex",
          gap: 4,
          flexWrap: "wrap",
          borderBottom: "1px solid var(--border)",
          marginBottom: 20,
        }}
      >
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: tab === t ? 700 : 500,
              border: "none",
              borderBottom: tab === t ? "2px solid var(--primary, #0ea5e9)" : "2px solid transparent",
              background: "transparent",
              color: tab === t ? "var(--primary, #0ea5e9)" : "var(--text-muted)",
              cursor: "pointer",
            }}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </nav>

      {tab === "overview" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <section className="user-page-card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700 }}>About this basket</h3>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--text-muted)" }}>
              {basket.shortDescription || "No description provided."}
            </p>
          </section>
          {basket.methodology ? (
            <section className="user-page-card" style={{ padding: 16 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700 }}>Methodology</h3>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap" }}>{basket.methodology}</p>
            </section>
          ) : null}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            <div className="user-page-card" style={{ padding: 14 }}>
              <p style={{ margin: 0, fontSize: 11, color: "var(--text-muted)" }}>Stocks</p>
              <p style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 800 }}>{basket.stockCount ?? basket.stocks.length}</p>
            </div>
            <div className="user-page-card" style={{ padding: 14 }}>
              <p style={{ margin: 0, fontSize: 11, color: "var(--text-muted)" }}>Rebalance</p>
              <p style={{ margin: "4px 0 0", fontSize: 14, fontWeight: 700, textTransform: "capitalize" }}>
                {basket.rebalanceFrequency}
              </p>
            </div>
            <div className="user-page-card" style={{ padding: 14 }}>
              <p style={{ margin: 0, fontSize: 11, color: "var(--text-muted)" }}>Last Updated</p>
              <p style={{ margin: "4px 0 0", fontSize: 13, fontWeight: 600 }}>
                {basket.lastRebalancedAt
                  ? new Date(basket.lastRebalancedAt).toLocaleDateString("en-IN")
                  : new Date(basket.updatedAt ?? basket.createdAt ?? Date.now()).toLocaleDateString("en-IN")}
              </p>
            </div>
            <div className="user-page-card" style={{ padding: 14 }}>
              <p
                style={{ margin: 0, fontSize: 11, color: "var(--text-muted)" }}
                title="Basket return minus benchmark return since the basket was created, in percentage points."
              >
                vs benchmark
              </p>
              {/* Percentage points, and said so: +24% against +18% is "ahead by
                  6 points", not "6% better". Measured since inception, the one
                  comparison every basket has. */}
              <p style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 800 }}>
                {p.cumulativeExcess == null
                  ? "—"
                  : `${p.cumulativeExcess > 0 ? "+" : ""}${p.cumulativeExcess.toFixed(2)} pts`}
              </p>
            </div>
            {/* Risk-adjusted, so it only appears when beta was measurable. */}
            <div className="user-page-card" style={{ padding: 14 }}>
              <p
                style={{ margin: 0, fontSize: 11, color: "var(--text-muted)" }}
                title={`Jensen's alpha — return above what this basket's risk level predicted${
                  p.beta != null ? ` (beta ${p.beta.toFixed(2)})` : ""
                }.`}
              >
                Alpha (1Y){p.beta != null ? ` · β ${p.beta.toFixed(2)}` : ""}
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 800 }}>
                {p.alpha != null ? formatReturnPct(p.alpha) : "—"}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "holdings" ? (
        !basket.stocks?.length ? (
          <div className="user-page-empty">
            <p style={{ margin: 0 }}>Holdings will be published soon.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 4px" }}>
              {basket.stocks.length} stocks · {totalWeight.toFixed(1)}% allocated
            </p>
            {basket.stocks.map((stock) => (
              <article key={stock.id} className="user-page-card" style={{ padding: "14px 16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                  <div>
                    <strong style={{ fontSize: 15 }}>{stock.symbol}</strong>
                    <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>{stock.stockName}</p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    {/* The return this holding has produced since the basket
                        started holding it. Both numbers it comes from were
                        already here and neither was ever subtracted, so the row
                        showed a weight and a price and never said how the stock
                        was doing. */}
                    <p
                      style={{
                        margin: 0,
                        fontSize: 15,
                        fontWeight: 700,
                        color:
                          stock.returnPct == null
                            ? "var(--text)"
                            : stock.returnPct >= 0
                              ? "var(--success, #16a34a)"
                              : "var(--danger, #dc2626)",
                      }}
                    >
                      {stock.returnPct == null ? "—" : formatReturnPct(stock.returnPct)}
                    </p>
                    <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
                      {stock.weightPct != null ? `${stock.weightPct}% weight` : "no weight set"}
                      {stock.cmp != null ? ` · ₹${stock.cmp.toLocaleString("en-IN")}` : ""}
                    </p>
                    {stock.entryPrice != null && stock.cmp != null ? (
                      <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--text-muted)" }}>
                        from ₹{stock.entryPrice.toLocaleString("en-IN")}
                      </p>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : null}

      {tab === "rebalance" ? (
        !basket.rebalanceEvents?.length ? (
          <div className="user-page-empty">
            <p style={{ margin: 0 }}>No rebalance history yet.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {basket.rebalanceEvents.map((ev) => (
              <article key={ev.id} className="user-page-card" style={{ padding: "14px 16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <strong>{actionLabel(ev.action)}</strong>
                    <span style={{ marginLeft: 8, color: "var(--text-muted)" }}>{ev.symbol}</span>
                    {ev.stockName ? (
                      <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-muted)" }}>{ev.stockName}</p>
                    ) : null}
                  </div>
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {new Date(ev.createdAt).toLocaleDateString("en-IN")}
                  </span>
                </div>
                {(ev.oldWeight != null || ev.newWeight != null) && (
                  <p style={{ margin: "8px 0 0", fontSize: 13 }}>
                    Weight: {ev.oldWeight ?? "—"}% → {ev.newWeight ?? "—"}%
                  </p>
                )}
                {ev.reason ? (
                  <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--text-muted)" }}>{ev.reason}</p>
                ) : null}
              </article>
            ))}
          </div>
        )
      ) : null}

      {tab === "performance" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="user-page-card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 2px", fontSize: 15, fontWeight: 700 }}>
              {basket.benchmark ? `Since creation vs ${basket.benchmark}` : "Since creation"}
            </h3>
            <p style={{ margin: "0 0 14px", fontSize: 11, color: "var(--text-muted)" }}>
              {basket.createdAt
                ? `Measured from ${new Date(basket.createdAt).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}, recalculated after every close.`
                : "Recalculated after every close."}
              {/* A basket whose benchmark was deleted still has its own returns;
                  it simply has nothing to be compared against, and saying so is
                  better than an empty second line in the chart. */}
              {basket.benchmark ? null : " No benchmark is set, so there is nothing to compare against yet."}
            </p>
            <BasketReturnChart rows={basket.dailyReturns ?? []} benchmarkName={basket.benchmark} />
          </div>

          <div className="user-page-card" style={{ padding: 16 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700 }}>
            {basket.benchmark ? `Returns vs ${basket.benchmark}` : "Returns"}
          </h3>
          <div className="finuer-basket-returns-grid">
            {PERIODS.map(({ key, label }) => {
              const fieldMap: Record<FinuerBasketTimePeriod, keyof PerformanceDetail> = {
                "1_month": "oneMonthReturn",
                "3_months": "threeMonthReturn",
                "6_months": "sixMonthReturn",
                "1_year": "oneYearReturn",
                "3_years": "threeYearReturn",
                "5_years": "fiveYearReturn",
                since_launch: "sinceLaunchReturn",
              };
              const benchMap: Record<FinuerBasketTimePeriod, keyof PerformanceDetail> = {
                "1_month": "benchmarkOneMonth",
                "3_months": "benchmarkThreeMonth",
                "6_months": "benchmarkSixMonth",
                "1_year": "benchmarkOneYear",
                "3_years": "benchmarkThreeYear",
                "5_years": "benchmarkFiveYear",
                since_launch: "benchmarkSinceLaunch",
              };
              const br = p[fieldMap[key]] as number | null;
              const bench = p[benchMap[key]] as number | null;
              return (
                <div key={key} className="finuer-basket-return-cell">
                  <div className="finuer-basket-return-cell-label">{label}</div>
                  <div className="finuer-basket-return-cell-value">{formatReturnPct(br)}</div>
                  <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                    Bench {formatReturnPct(bench)}
                  </div>
                </div>
              );
            })}
          </div>
          <p style={{ margin: "16px 0 0", fontSize: 11, color: "var(--text-muted)" }}>
            Returns are calculated automatically from basket holdings and benchmark index data.
          </p>
          </div>
        </div>
      ) : null}

      {tab === "compare" ? (
        <div className="user-page-card" style={{ padding: 16 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700 }}>
            {basket.benchmark ? `Basket vs ${basket.benchmark}` : "Basket returns"}
          </h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)" }}>
                <th style={{ textAlign: "left", padding: "8px 4px" }}>Period</th>
                <th style={{ textAlign: "right", padding: "8px 4px" }}>Basket</th>
                <th style={{ textAlign: "right", padding: "8px 4px" }}>Benchmark</th>
                <th style={{ textAlign: "right", padding: "8px 4px" }}>Alpha</th>
              </tr>
            </thead>
            <tbody>
              {PERIODS.map(({ key, label }) => {
                const fieldMap: Record<FinuerBasketTimePeriod, keyof PerformanceDetail> = {
                  "1_month": "oneMonthReturn",
                  "3_months": "threeMonthReturn",
                  "6_months": "sixMonthReturn",
                  "1_year": "oneYearReturn",
                  "3_years": "threeYearReturn",
                  "5_years": "fiveYearReturn",
                  since_launch: "sinceLaunchReturn",
                };
                const benchMap: Record<FinuerBasketTimePeriod, keyof PerformanceDetail> = {
                  "1_month": "benchmarkOneMonth",
                  "3_months": "benchmarkThreeMonth",
                  "6_months": "benchmarkSixMonth",
                  "1_year": "benchmarkOneYear",
                  "3_years": "benchmarkThreeYear",
                  "5_years": "benchmarkFiveYear",
                  since_launch: "benchmarkSinceLaunch",
                };
                const br = p[fieldMap[key]] as number | null;
                const bench = p[benchMap[key]] as number | null;
                const alpha = br != null && bench != null ? br - bench : null;
                return (
                  <tr key={key} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "10px 4px" }}>{label}</td>
                    <td style={{ textAlign: "right", padding: "10px 4px" }}>{formatReturnPct(br)}</td>
                    <td style={{ textAlign: "right", padding: "10px 4px" }}>{formatReturnPct(bench)}</td>
                    <td style={{ textAlign: "right", padding: "10px 4px", fontWeight: 700 }}>{formatReturnPct(alpha)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      </>
      ) : null}
    </UserPageSection>
  );
}
