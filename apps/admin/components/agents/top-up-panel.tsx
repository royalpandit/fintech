"use client";

import { useCallback, useEffect, useState } from "react";
import { FiCheck, FiX, FiZap } from "react-icons/fi";
import { salePrice, rupees } from "@/lib/sale-price";

/*
 * Buy more replies without leaving the conversation.
 *
 * Running out mid-question used to end in a link to /user/subscriptions: the
 * reader lost the thread they were in, bought something on another page, then
 * had to find their way back and remember what they were asking. The packs and
 * the Pro plans are the same ones that page sells, read from the same two
 * endpoints and bought through the same two; only the place changed.
 *
 * Everything shown here is admin-set — sizes, prices, what the plan includes.
 * Nothing in this file names a number.
 */

type Pack = {
  slug: string;
  label: string;
  tagline: string | null;
  queries: number;
  priceInr: number;
  mrpInr: number | null;
  perQuery: number;
};

type Plan = {
  id: string;
  label: string;
  priceInr: number;
  durationDays: number | null;
  mrpInr?: number | null;
  aiQueriesPerMonth?: number;
  badge: string | null;
  isPurchasable?: boolean;
  unlocksPremiumBaskets?: boolean;
};

export type TopUpResult = {
  /** Replies now in hand, after the purchase. */
  credits: number;
  /** True when the purchase was a plan rather than a pack. */
  wentPro: boolean;
};

function perLabel(days: number | null): string {
  if (days == null) return "forever";
  if (days >= 365) return "year";
  if (days >= 28 && days <= 31) return "month";
  if (days >= 88 && days <= 95) return "quarter";
  return `${days} days`;
}

/** The green "60% OFF" pill, or nothing when the item is sold at face value. */
function OffBadge({ price, mrp }: { price: number; mrp: number | null | undefined }) {
  const sale = salePrice(price, mrp);
  if (!sale.percentOff) return null;
  return (
    <span
      style={{
        fontSize: 9.5,
        fontWeight: 800,
        padding: "1px 6px",
        borderRadius: 999,
        background: "rgba(16,185,129,0.14)",
        color: "#047857",
        flexShrink: 0,
      }}
    >
      {sale.percentOff}% OFF
    </span>
  );
}

/**
 * The price on the buy button, with the saving when there is one.
 *
 * On a button there is no room for a second line, so the "was" figure rides
 * inside it struck through. The percentage goes on the row above, where the
 * eye lands first.
 */
function PriceTag({ price, mrp }: { price: number; mrp: number | null | undefined }) {
  const sale = salePrice(price, mrp);
  return (
    <>
      {sale.was != null && (
        <span style={{ opacity: 0.72, textDecoration: "line-through", marginRight: 5, fontWeight: 600 }}>
          {rupees(sale.was)}
        </span>
      )}
      {rupees(sale.price)}
    </>
  );
}

export default function TopUpPanel({
  isPro,
  onClose,
  onPurchased,
}: {
  isPro: boolean;
  onClose: () => void;
  onPurchased: (r: TopUpResult) => void;
}) {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    try {
      const [packRes, planRes] = await Promise.all([
        fetch("/api/v1/finuer-pro/ai-packs", { cache: "no-store" }),
        // Only needed for the upgrade option, which Pro members don't see.
        isPro ? Promise.resolve(null) : fetch("/api/v1/finuer-pro", { cache: "no-store" }),
      ]);
      const packJson = await packRes.json();
      if (packJson.ok || packJson.status) setPacks(packJson.packs ?? []);
      if (planRes) {
        const planJson = await planRes.json();
        if (planJson.ok || planJson.status) {
          // The same test the pricing cards use: on sale, and actually a Pro
          // plan rather than the free baseline.
          setPlans(
            (planJson.plans ?? []).filter(
              (p: Plan) => p.isPurchasable !== false && p.unlocksPremiumBaskets !== false && p.priceInr > 0,
            ),
          );
        }
      }
    } catch {
      setError("Could not load what's on sale. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }, [isPro]);

  useEffect(() => {
    void load();
  }, [load]);

  async function buyPack(pack: Pack) {
    setBusy(pack.slug);
    setError("");
    try {
      const res = await fetch("/api/v1/finuer-pro/ai-packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: pack.slug }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not add the replies");
      setDone(`${j.queries} replies added — ask away.`);
      onPurchased({ credits: Number(j.credits ?? 0), wentPro: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the replies");
    } finally {
      setBusy(null);
    }
  }

  async function subscribe(plan: Plan) {
    setBusy(plan.id);
    setError("");
    try {
      const res = await fetch("/api/v1/finuer-pro/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not activate the plan");
      setDone(`${j.planLabel} is active — your monthly allowance has reset.`);
      onPurchased({ credits: 0, wentPro: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not activate the plan");
    } finally {
      setBusy(null);
    }
  }

  const card: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: "9px 11px",
    borderRadius: 10,
    border: "1px solid var(--border)",
    background: "var(--bg)",
  };

  const buy: React.CSSProperties = {
    flexShrink: 0,
    padding: "6px 14px",
    borderRadius: 8,
    border: "none",
    background: "#0284C7",
    color: "#fff",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
  };

  return (
    <div
      className="agent-col"
      style={{
        border: "1px solid rgba(2,132,199,0.35)",
        background: "var(--surface)",
        borderRadius: 12,
        padding: 12,
        marginBottom: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <FiZap size={14} style={{ color: "#0284C7", flexShrink: 0 }} />
        <strong style={{ fontSize: 13 }}>Out of replies</strong>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{
            marginLeft: "auto",
            display: "inline-flex",
            padding: 4,
            borderRadius: 7,
            border: "1px solid var(--border)",
            background: "var(--surface-2)",
            cursor: "pointer",
            color: "var(--text-muted)",
          }}
        >
          <FiX size={13} />
        </button>
      </div>

      {done ? (
        <p
          style={{
            margin: 0,
            display: "flex",
            alignItems: "center",
            gap: 7,
            fontSize: 12.5,
            color: "#047857",
          }}
        >
          <FiCheck size={14} /> {done}
        </p>
      ) : loading ? (
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>Loading…</p>
      ) : (
        <>
          {error && (
            <p style={{ margin: "0 0 8px", fontSize: 12.5, color: "#b91c1c" }}>{error}</p>
          )}

          {packs.length > 0 && (
            <div style={{ display: "grid", gap: 7, marginBottom: plans.length ? 10 : 0 }}>
              {packs.map((p) => (
                <div key={p.slug} style={card}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                      {p.label}
                      <OffBadge price={p.priceInr} mrp={p.mrpInr} />
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      ₹{p.perQuery.toFixed(2)} per reply · never expires
                    </div>
                  </div>
                  <button type="button" style={buy} disabled={busy != null} onClick={() => buyPack(p)}>
                    {busy === p.slug ? "Adding…" : <PriceTag price={p.priceInr} mrp={p.mrpInr} />}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Heavy users are better off on the plan, so it is offered beside the
              packs rather than hidden behind another page. */}
          {!isPro && plans.length > 0 && (
            <div style={{ display: "grid", gap: 7 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                Or get a bigger allowance every month
              </div>
              {plans.map((p) => (
                <div key={p.id} style={card}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                      {p.label}
                      <OffBadge price={p.priceInr} mrp={p.mrpInr} />
                      {p.badge && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 9.5,
                            fontWeight: 700,
                            padding: "1px 6px",
                            borderRadius: 999,
                            background: "rgba(245,158,11,0.14)",
                            color: "#b45309",
                          }}
                        >
                          {p.badge}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {p.aiQueriesPerMonth != null
                        ? `${p.aiQueriesPerMonth} replies a month`
                        : "Full access"}{" "}
                      · per {perLabel(p.durationDays)}
                    </div>
                  </div>
                  <button
                    type="button"
                    style={{ ...buy, background: "#047857" }}
                    disabled={busy != null}
                    onClick={() => subscribe(p)}
                  >
                    {busy === p.id ? "Activating…" : <PriceTag price={p.priceInr} mrp={p.mrpInr} />}
                  </button>
                </div>
              ))}
            </div>
          )}

          {packs.length === 0 && plans.length === 0 && (
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>
              Nothing is on sale right now — your allowance resets on the 1st.
            </p>
          )}
        </>
      )}
    </div>
  );
}
