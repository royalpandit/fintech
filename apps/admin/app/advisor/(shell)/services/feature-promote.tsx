"use client";

import { useEffect, useState } from "react";
import { FiStar } from "react-icons/fi";

type Tier = {
  id: string;
  label: string;
  tagline: string | null;
  priceInr: number;
  durationDays: number;
  badge: string | null;
};

type Status = {
  featured: boolean;
  featuredUntil: string | null;
  tier: string | null;
  daysLeft?: number;
  tiers?: Tier[];
};

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function fmt(d: string | null) {
  return d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
}

// Advisors pay to appear as a "Featured Analyst" at the top of Trades.
//
// Tiers and pricing arrive from the API (backed by `sponsorship_tiers`), so
// super-admin can change them without a redeploy — they used to be a hardcoded
// array here, which meant the price on this button was the only place the
// number existed. The card itself is still not charged; the purchase records a
// `payments` row with provider "dev_bypass" until a gateway lands.
export default function FeaturePromote() {
  const [status, setStatus] = useState<Status | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function apply(d: Status | null) {
    if (!d) return;
    setStatus(d);
    if (Array.isArray(d.tiers)) setTiers(d.tiers);
  }

  useEffect(() => {
    fetch("/api/v1/advisor/feature")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && apply(d.data ?? d))
      .catch(() => {});
  }, []);

  async function buy(tier: string) {
    setBusy(tier);
    setError(null);
    try {
      const r = await fetch("/api/v1/advisor/feature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d?.error ?? "Could not activate the placement.");
        return;
      }
      apply(d.data ?? d);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (!confirm("Remove your featured placement?")) return;
    setBusy("cancel");
    try {
      const r = await fetch("/api/v1/advisor/feature", { method: "DELETE" });
      const d = await r.json();
      apply(d.data ?? d);
    } finally {
      setBusy(null);
    }
  }

  const active = status?.featured;

  return (
    <article className="card" style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <FiStar size={16} style={{ color: "var(--text-muted)" }} />
        <h3 style={{ margin: 0 }}>Featured Analyst promotion</h3>
        {active && (
          <span
            style={{
              padding: "2px 9px",
              borderRadius: 999,
              fontSize: 10,
              fontWeight: 700,
              background: "var(--surface-2)",
              color: "var(--text-muted)",
            }}
          >
            Active until {fmt(status?.featuredUntil ?? null)}
          </span>
        )}
      </div>
      <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
        Pin your profile to the top of Trades and the Featured Analysts rail.
        Prices are set by super-admin under Sponsorship.
      </p>
      {tiers.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
          No promotion tiers are available right now.
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
          {tiers.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => buy(t.id)}
              disabled={busy != null}
              title={t.tagline ?? undefined}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: 12,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                cursor: busy ? "wait" : "pointer",
                color: "var(--text)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{t.label}</span>
                {t.badge ? (
                  <span style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)" }}>{t.badge}</span>
                ) : null}
              </div>
              <div style={{ marginTop: 6, fontSize: 16, fontWeight: 700, letterSpacing: -0.3 }}>
                {busy === t.id ? "Activating…" : inr(t.priceInr)}
              </div>
              <div style={{ marginTop: 2, fontSize: 12, color: "var(--text-muted)" }}>
                {active ? "Extend" : "Feature"}
                {t.tagline ? ` · ${t.tagline}` : ""}
              </div>
            </button>
          ))}
        </div>
      )}
      {active && (
        <button
          type="button"
          onClick={cancel}
          disabled={busy != null}
          style={{
            marginTop: 10,
            padding: 0,
            fontSize: 13,
            border: "none",
            background: "none",
            color: "var(--text-muted)",
            cursor: busy ? "wait" : "pointer",
          }}
        >
          {busy === "cancel" ? "Removing…" : "Remove placement"}
        </button>
      )}

      {error && (
        <p style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--danger, #dc2626)" }} role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
