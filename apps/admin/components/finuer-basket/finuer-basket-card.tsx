import Link from "next/link";
import { formatReturnPct, type FinuerBasketTimePeriod } from "@/lib/finuer-basket";
import BasketSparkline from "./basket-sparkline";
import BasketCardWatchButton from "@/components/finuer-basket/basket-card-watch-button";

export type FinuerBasketCardData = {
  id: number;
  basketName: string;
  shortDescription: string | null;
  // Nullable since the catalogues became independent: deleting a market, type
  // or benchmark unlinks the baskets that used it rather than being refused.
  market: string | null;
  type: string | null;
  benchmark: string | null;
  rebalanceFrequency: string;
  requiredPlan: string;
  locked?: boolean;
  stockCount?: number;
  lastRebalancedAt?: string | null;
  updatedAt?: string;
  createdAt?: string;
  /** Recent sessions of the since-inception comparison, for the sparkline. */
  dailyReturns?: { date: string; basket: number | null; benchmark: number | null }[];
  performance: {
    oneMonthReturn: number | null;
    threeMonthReturn: number | null;
    sixMonthReturn: number | null;
    oneYearReturn: number | null;
    threeYearReturn: number | null;
    fiveYearReturn: number | null;
    sinceLaunchReturn: number | null;
    /** The index over the same span — the other half of the headline. */
    benchmarkSinceLaunch?: number | null;
    basketReturn: number | null;
    benchmarkReturn: number | null;
    alpha?: number | null;
    excessReturn?: number | null;
    beta?: number | null;
    performanceStatus: "outperforming" | "underperforming" | "neutral";
    /** False when the basket has no benchmark to be measured against. */
    benchmarked?: boolean;
    /** Basket minus benchmark since inception, in percentage points. */
    cumulativeExcess?: number | null;
  };
};

const PERIOD_LABELS: Record<FinuerBasketTimePeriod, string> = {
  "1_month": "1 Month",
  "3_months": "3 Months",
  "6_months": "6 Months",
  "1_year": "1 Year",
  "3_years": "3 Years",
  "5_years": "5 Years",
  since_launch: "Since Launch",
};

function fmtClass(value: number | null) {
  if (value == null) return "";
  if (value > 0) return " finuer-text-success";
  if (value < 0) return " finuer-text-danger";
  return "";
}

function marketEmoji(market: string | null) {
  if (market === "India") return "🇮🇳";
  if (market === "US") return "🇺🇸";
  if (market === "Global") return "🌍";
  return "📊";
}

type Props = {
  basket: FinuerBasketCardData;
  timePeriod?: FinuerBasketTimePeriod;
  linkable?: boolean;
  /** List cards: 1Y + benchmark only. Detail header can use compact. */
  variant?: "list" | "compact";
  /*
   * The name of the plan that unlocks this, as the admin set it.
   *
   * The lock used to say "Finuer Pro" because that is what the plan was called
   * when the overlay was written. It arrives with the baskets now, so renaming
   * the plan renames the lock. The default covers the first paint, before the
   * list has loaded.
   */
  proLabel?: string;
};

export default function FinuerBasketCard({
  basket,
  timePeriod = "1_year",
  linkable = true,
  variant = "list",
  proLabel = "Finuer Pro",
}: Props) {
  const p = basket.performance;
  const outperforming = p.performanceStatus === "outperforming";
  const underperforming = p.performanceStatus === "underperforming";
  // A missing benchmark is not a bad result, and must not be shown as one.
  const benchmarked = p.benchmarked !== false;
  /*
   * The headline is the basket's whole life, not a calendar year.
   *
   * A card led with "1 Year Return", which a basket created last week does not
   * have — so every new basket opened with a dash and nothing to judge. Since
   * inception is the one figure every basket has from its first session, and it
   * is also the only span a subscriber could have acted on.
   */
  const sinceInception = p.sinceLaunchReturn;
  const benchSince = p.benchmarkSinceLaunch;
  const excess = p.cumulativeExcess ?? null;
  const isPremiumLocked = Boolean(basket.locked);
  /*
   * Only "Premium" is a badge. "FREE" was on almost every card and in the feed,
   * saying nothing a reader could act on — a label that appears everywhere
   * carries no information, and it was competing with the return for attention.
   */
  const showPlanBadge = basket.requiredPlan === "premium";
  const startedOn = basket.createdAt
    ? new Date(basket.createdAt).toLocaleDateString("en-IN", {
        day: "numeric", month: "short", year: "numeric",
      })
    : null;

  const card = (
    <article
      className={`user-page-card finuer-basket-card${isPremiumLocked ? " finuer-basket-card--locked" : ""}${variant === "compact" ? " finuer-basket-card--compact" : ""}`}
    >
      <div className="finuer-basket-card-head">
        <div className="finuer-basket-card-icon" aria-hidden>
          {marketEmoji(basket.market)}
        </div>
        <div className="finuer-basket-card-info">
          <h3 className="finuer-basket-card-title">{basket.basketName}</h3>
          {basket.shortDescription ? (
            <p className="finuer-basket-card-desc">{basket.shortDescription}</p>
          ) : null}
        </div>
        <div className="finuer-basket-card-actions">
          {showPlanBadge ? (
            <span className="finuer-basket-plan-badge finuer-basket-plan-badge--premium">Premium</span>
          ) : null}
          {linkable ? <BasketCardWatchButton basketId={basket.id} /> : null}
        </div>
      </div>

      <div className="finuer-basket-tags">
        {/* A tag only appears when there is something to put in it — an empty
            pill reads as a loading state rather than an unset label. */}
        {basket.market ? <span className="finuer-basket-tag">{basket.market}</span> : null}
        {basket.type ? <span className="finuer-basket-tag">{basket.type}</span> : null}
        <span className="finuer-basket-tag">{basket.rebalanceFrequency}</span>
        {basket.stockCount != null && basket.stockCount > 0 ? (
          <span className="finuer-basket-tag">{basket.stockCount} stocks</span>
        ) : null}
      </div>

      {variant === "list" ? (
        <div className={isPremiumLocked ? "premium-text-blur" : undefined}>
          <div className="finuer-basket-hero-return">
            <div>
              <p className="finuer-basket-hero-return-label">
                Since inception{startedOn ? ` · ${startedOn}` : ""}
              </p>
              <p className={`finuer-basket-hero-return-value${fmtClass(sinceInception)}`}>
                {formatReturnPct(sinceInception)}
              </p>
            </div>
            {/* No verdict on a locked card: its numbers are withheld, so any
                label would be a claim about data the reader cannot see. */}
            {isPremiumLocked ? null : (
            <span
              className={`finuer-basket-status-pill ${
                !benchmarked
                  ? ""
                  : outperforming
                    ? "finuer-basket-status-pill--up"
                    : underperforming
                      ? "finuer-basket-status-pill--down"
                      : ""
              }`}
            >
              <span className="finuer-basket-status-dot" />
              {!benchmarked
                ? "Not benchmarked"
                : outperforming
                  ? "Outperforming"
                  : underperforming
                    ? "Underperforming"
                    : "Matching benchmark"}
              {benchmarked && excess != null && excess !== 0
                ? ` ${excess > 0 ? "+" : ""}${excess.toFixed(1)} pts`
                : ""}
            </span>
            )}
          </div>

          {/* The shape of how it got there. A number alone asks to be taken on
              trust; the line is what makes one basket worth opening. */}
          {basket.dailyReturns && basket.dailyReturns.length > 1 ? (
            <div className="finuer-basket-spark">
              <BasketSparkline rows={basket.dailyReturns} benchmarkName={basket.benchmark} />
            </div>
          ) : null}

          <div className="finuer-basket-benchmark-box">
            <p className="finuer-basket-benchmark-title">
              {basket.benchmark ? `vs ${basket.benchmark}` : "No benchmark set"}
            </p>
            <div className="finuer-basket-benchmark-compare">
              <div className="finuer-basket-benchmark-stat">
                <span className="finuer-basket-benchmark-stat-label">Basket</span>
                <span className={`finuer-basket-benchmark-stat-value${fmtClass(sinceInception)}`}>
                  {formatReturnPct(sinceInception)}
                </span>
              </div>
              <div className="finuer-basket-benchmark-stat">
                <span className="finuer-basket-benchmark-stat-label">Benchmark</span>
                <span className={`finuer-basket-benchmark-stat-value${fmtClass(benchSince)}`}>
                  {formatReturnPct(benchSince)}
                </span>
              </div>
              {excess != null ? (
                <div className="finuer-basket-benchmark-stat">
                  <span
                    className="finuer-basket-benchmark-stat-label"
                    title="Basket return minus benchmark return since inception, in percentage points."
                  >
                    Difference
                  </span>
                  <span className={`finuer-basket-benchmark-stat-value${fmtClass(excess)}`}>
                    {excess > 0 ? "+" : ""}
                    {excess.toFixed(2)} pts
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Says the card is a door. Without it a reader has to discover that
              by clicking, which is the thing we want them to do. */}
          {linkable ? (
            <div className="finuer-basket-card-cta">
              <span>
                {basket.stockCount != null && basket.stockCount > 0
                  ? `${basket.stockCount} holdings`
                  : "Holdings"}
                {basket.lastRebalancedAt
                  ? ` · rebalanced ${new Date(basket.lastRebalancedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                  : ""}
              </span>
              <span className="finuer-basket-card-cta-link">View basket →</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {isPremiumLocked && variant === "list" ? (
        <div className="finuer-basket-lock-overlay">
          <p className="finuer-basket-lock-title">Finuer Pro</p>
          <p className="finuer-basket-lock-copy">
            Premium basket — open for details, or upgrade to unlock full holdings &amp; returns.
          </p>
          <Link
            href="/user/subscriptions#finuer-pro"
            className="finuer-basket-lock-cta"
            onClick={(e) => e.stopPropagation()}
          >
            View Pro plans
          </Link>
        </div>
      ) : null}
    </article>
  );

  if (!linkable) return card;

  // Any basket (including premium) opens the detail page on click.
  return (
    <Link href={`/user/finuer-basket/${basket.id}`} style={{ textDecoration: "none", color: "inherit" }}>
      {card}
    </Link>
  );
}
