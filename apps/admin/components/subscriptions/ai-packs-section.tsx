"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FiMessageSquare, FiZap } from "react-icons/fi";
import { salePrice, rupees } from "@/lib/sale-price";

/*
 * Top-up replies, for when the month's allowance runs out.
 *
 * Sits directly under Finuer Pro on /user/subscriptions, because it answers the
 * question the Pro block raises: what happens when the replies are gone. The
 * `ai-packs` id is the anchor every "Buy more replies" link points at — from the
 * agent chat composer and from the holding-insight panel.
 *
 * Everything here is admin-set: the sizes, the prices, and the monthly allowance
 * this compares against. Nothing is hardcoded, which is why the balance is
 * fetched rather than passed down — the same component is correct on any plan.
 */

type Pack = {
  id: number;
  slug: string;
  label: string;
  tagline: string | null;
  queries: number;
  priceInr: number;
  mrpInr: number | null;
  perQuery: number;
};

type Balance = {
  isPro: boolean;
  planLabel: string;
  limit: number;
  used: number;
  remaining: number;
  credits: number;
  total: number;
};

export default function AiPacksSection() {
  const rootRef = useRef<HTMLElement>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/finuer-pro/ai-packs", { cache: "no-store" });
      const j = await res.json();
      if (j.ok || j.status) {
        setPacks(j.packs ?? []);
        setBalance(j.balance ?? null);
      }
    } catch {
      /* The section simply doesn't render rather than showing a broken box. */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Arrived from a "Buy more replies" link — scroll here once the packs exist.
  useEffect(() => {
    if (!loaded || packs.length === 0) return;
    if (window.location.hash !== "#ai-packs") return;
    rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loaded, packs.length]);

  async function buy(pack: Pack) {
    setBusy(pack.slug);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/v1/finuer-pro/ai-packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: pack.slug }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not add the replies");
      setMsg(`${j.queries} replies added — you now have ${j.credits} in hand.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the replies");
    } finally {
      setBusy(null);
    }
  }

  // Nothing on sale, or signed out: say nothing rather than show an empty shelf.
  if (!loaded || packs.length === 0) return null;

  const out = balance != null && balance.total < 1;

  return (
    <section ref={rootRef} id="ai-packs" className="fpro" style={{ marginTop: 14 }}>
      <div className="fpro-head">
        <div className="fpro-head-text">
          <div className="fpro-title-row">
            <FiMessageSquare size={15} className="fpro-bolt" />
            <h2>AI replies</h2>
            {balance && (
              <span className={`fpro-state${out ? "" : " on"}`}>
                {balance.total} left
              </span>
            )}
          </div>
          <p>
            {balance
              ? `${balance.remaining} of ${balance.limit} from your ${balance.planLabel} plan this month` +
                (balance.credits > 0 ? `, plus ${balance.credits} bought` : "") +
                ". Bought replies don't expire when the month turns over."
              : "Top up when your monthly replies run out."}
          </p>
        </div>
      </div>

      {/* How much of the month's allowance is gone, at a glance. Bought replies
          are deliberately not in this bar: they aren't part of the month. */}
      {balance && balance.limit > 0 && (
        <div
          aria-hidden
          style={{
            height: 6,
            borderRadius: 999,
            background: "var(--surface-2)",
            overflow: "hidden",
            margin: "2px 0 12px",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${Math.min(100, (balance.used / balance.limit) * 100)}%`,
              borderRadius: 999,
              background: balance.remaining > 0 ? "#0284C7" : "#D97706",
              transition: "width 0.3s",
            }}
          />
        </div>
      )}

      {out && (
        <p className="fpro-note fpro-note-warn">
          <FiZap size={13} /> You&apos;re out of replies for this month
          {balance && !balance.isPro
            ? " — buy a pack below, or go Pro for a bigger monthly allowance."
            : " — buy a pack below, or wait for your allowance to reset on the 1st."}
        </p>
      )}
      {error && <p className="fpro-note fpro-note-err">{error}</p>}
      {msg && <p className="fpro-note fpro-note-ok">{msg}</p>}

      <div className="fpro-grid">
        {packs.map((p) => (
          <article key={p.slug} className="fpro-card">
            <h3>{p.label}</h3>
            {p.tagline && <p className="fpro-card-tagline">{p.tagline}</p>}
            {(() => {
              const sale = salePrice(p.priceInr, p.mrpInr);
              return (
                <>
                  {sale.percentOff != null && (
                    <p className="fpro-card-sale">
                      <span className="fpro-card-was">{rupees(sale.was ?? 0)}</span>
                      <span className="fpro-card-off">{sale.percentOff}% OFF</span>
                    </p>
                  )}
                  <p className="fpro-card-price">
                    ₹{p.priceInr.toLocaleString("en-IN")}
                    <span> / {p.queries} replies</span>
                  </p>
                </>
              );
            })()}
            {/* The per-reply price is the only way to compare two packs of
                different sizes without doing the division yourself. */}
            <p
              style={{
                margin: "0 0 12px",
                fontSize: 11.5,
                color: "var(--text-muted)",
              }}
            >
              ₹{p.perQuery.toFixed(2)} per reply · never expires
            </p>
            <button
              type="button"
              className="fpro-btn fpro-card-cta"
              onClick={() => buy(p)}
              disabled={busy != null}
            >
              {busy === p.slug ? "Adding…" : "Buy"}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
