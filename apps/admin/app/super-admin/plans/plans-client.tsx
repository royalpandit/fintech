"use client";

import { useCallback, useEffect, useState } from "react";
import { FiEdit2, FiPlus, FiTrash2, FiX, FiCheck } from "react-icons/fi";
import UserAccessPanel from "@/components/super-admin/user-access-panel";
import { salePrice, rupees } from "@/lib/sale-price";

type Plan = {
  id: number;
  slug: string;
  label: string;
  tagline: string | null;
  priceInr: number;
  mrpInr: number | null;
  durationDays: number | null;
  features: string[];
  unlocksPremiumBaskets: boolean;
  aiQueriesPerMonth: number;
  communitiesOwned: number;
  paperBalanceCap: number;
  isPurchasable: boolean;
  isActive: boolean;
  badge: string | null;
  sortOrder: number;
  updatedAt: string | null;
};

/** A top-up pack of AI replies, sold when a plan's monthly allowance runs out. */
type Pack = {
  id: number;
  slug: string;
  label: string;
  tagline: string | null;
  queries: number;
  priceInr: number;
  mrpInr: number | null;
  isActive: boolean;
  sortOrder: number;
  updatedAt: string | null;
};

type Member = {
  userId: number;
  fullName: string;
  email: string;
  role: string;
  planId: string | null;
  planLabel: string | null;
  expiresAt: string | null;
  credits: number;
};

/** Editor state — features are edited as one textarea, one bullet per line. */
type Draft = {
  slug: string;
  label: string;
  tagline: string;
  priceInr: string;
  mrpInr: string;
  durationDays: string;
  featuresText: string;
  unlocksPremiumBaskets: boolean;
  aiQueriesPerMonth: string;
  communitiesOwned: string;
  paperBalanceCap: string;
  isPurchasable: boolean;
  isActive: boolean;
  badge: string;
  sortOrder: string;
};

const BLANK: Draft = {
  slug: "",
  label: "",
  tagline: "",
  priceInr: "0",
  mrpInr: "",
  durationDays: "30",
  featuresText: "",
  unlocksPremiumBaskets: true,
  aiQueriesPerMonth: "99",
  communitiesOwned: "5",
  paperBalanceCap: "2000000",
  isPurchasable: true,
  isActive: true,
  badge: "",
  sortOrder: "10",
};

type PackDraft = {
  slug: string;
  label: string;
  tagline: string;
  queries: string;
  priceInr: string;
  mrpInr: string;
  isActive: boolean;
  sortOrder: string;
};

const BLANK_PACK: PackDraft = {
  slug: "",
  label: "",
  tagline: "",
  queries: "50",
  priceInr: "149",
  mrpInr: "",
  isActive: true,
  sortOrder: "10",
};

function toPackDraft(p: Pack): PackDraft {
  return {
    slug: p.slug,
    label: p.label,
    tagline: p.tagline ?? "",
    queries: String(p.queries),
    priceInr: String(p.priceInr),
    mrpInr: p.mrpInr == null ? "" : String(p.mrpInr),
    isActive: p.isActive,
    sortOrder: String(p.sortOrder),
  };
}

/**
 * "60% off · saves ₹3,000", under the Was field while it is being typed.
 *
 * The admin sets two prices and the discount is derived, so this is the only
 * place the percentage appears before the plan goes live — and it is the same
 * function the user-facing cards call, which is what stops the badge and the
 * price disagreeing.
 */
function SaleHint({ price, mrp }: { price: string; mrp: string }) {
  const sale = salePrice(Number(price) || 0, mrp.trim() === "" ? null : Number(mrp));
  if (!sale.percentOff) {
    return (
      <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 500 }}>
        {mrp.trim() === "" ? "No sale shown" : "Must be above the price — ignored"}
      </span>
    );
  }
  return (
    <span style={{ fontSize: 10.5, color: "#047857", fontWeight: 700 }}>
      {sale.percentOff}% off · saves {rupees(sale.saves ?? 0)}
    </span>
  );
}

/** The struck-through figure and the badge, exactly as a buyer sees them. */
function SaleMarks({ price, mrp }: { price: number; mrp: number | null }) {
  const sale = salePrice(price, mrp);
  if (!sale.percentOff) return null;
  return (
    <>
      <span
        style={{
          fontSize: 13,
          fontWeight: 600,
          color: "var(--text-muted)",
          textDecoration: "line-through",
          marginRight: 7,
        }}
      >
        {rupees(sale.was ?? 0)}
      </span>
      <span
        style={{
          fontSize: 10,
          fontWeight: 800,
          padding: "2px 7px",
          borderRadius: 999,
          background: "rgba(16,185,129,0.14)",
          color: "#047857",
          marginRight: 7,
          verticalAlign: "middle",
        }}
      >
        {sale.percentOff}% OFF
      </span>
    </>
  );
}

/** "₹20,00,000" — the form every rupee figure on this page is quoted in. */
function inr(n: number): string {
  return `₹${n.toLocaleString("en-IN")}`;
}

function toDraft(p: Plan): Draft {
  return {
    slug: p.slug,
    label: p.label,
    tagline: p.tagline ?? "",
    priceInr: String(p.priceInr),
    mrpInr: p.mrpInr == null ? "" : String(p.mrpInr),
    durationDays: p.durationDays == null ? "" : String(p.durationDays),
    featuresText: p.features.join("\n"),
    unlocksPremiumBaskets: p.unlocksPremiumBaskets,
    aiQueriesPerMonth: String(p.aiQueriesPerMonth),
    communitiesOwned: String(p.communitiesOwned),
    paperBalanceCap: String(p.paperBalanceCap),
    isPurchasable: p.isPurchasable,
    isActive: p.isActive,
    badge: p.badge ?? "",
    sortOrder: String(p.sortOrder),
  };
}

const inputStyle: React.CSSProperties = {
  height: 36,
  padding: "0 10px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 13,
  width: "100%",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "grid",
  gap: 4,
  fontSize: 11,
  fontWeight: 600,
  color: "var(--text-muted)",
};

export default function FinuerProPlansClient() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [migrated, setMigrated] = useState(true);
  const [packsMigrated, setPacksMigrated] = useState(true);

  // Pack editor
  const [packEditingId, setPackEditingId] = useState<number | null>(null);
  const [packCreating, setPackCreating] = useState(false);
  const [packDraft, setPackDraft] = useState<PackDraft>(BLANK_PACK);

  // Per-user AI replies
  const [creditEmail, setCreditEmail] = useState("");
  const [creditDelta, setCreditDelta] = useState("25");

  // Grant form
  const [email, setEmail] = useState("");
  const [grantPlanId, setGrantPlanId] = useState("");
  const [days, setDays] = useState(30);

  // Editor
  const [editingId, setEditingId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [catalogRes, packsRes, membersRes] = await Promise.all([
      fetch("/api/v1/admin/finuer-pro/plans"),
      fetch("/api/v1/admin/finuer-pro/ai-packs"),
      fetch("/api/v1/admin/finuer-pro"),
    ]);
    const catalog = await catalogRes.json();
    const packJson = await packsRes.json();
    const mem = await membersRes.json();
    if (catalog.ok || catalog.status) {
      setPlans(catalog.plans ?? []);
      setMigrated(catalog.migrated !== false);
      setGrantPlanId((prev) => {
        const purchasable = (catalog.plans as Plan[] | undefined)?.filter(
          (p) => p.unlocksPremiumBaskets && p.isActive,
        );
        if (prev && purchasable?.some((p) => p.slug === prev)) return prev;
        return purchasable?.[0]?.slug ?? "";
      });
    }
    if (packJson.ok || packJson.status) {
      setPacks(packJson.packs ?? []);
      setPacksMigrated(packJson.migrated !== false);
    }
    if (mem.ok || mem.status) setMembers(mem.members ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function beginEdit(p: Plan) {
    setCreating(false);
    setEditingId(p.id);
    setDraft(toDraft(p));
    setError("");
    setMsg("");
  }

  function beginCreate() {
    setEditingId(null);
    setCreating(true);
    setDraft({ ...BLANK, sortOrder: String((plans.at(-1)?.sortOrder ?? 0) + 1) });
    setError("");
    setMsg("");
  }

  function cancelEdit() {
    setEditingId(null);
    setCreating(false);
    setDraft(BLANK);
  }

  async function savePlan() {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const payload = {
        ...(editingId != null ? { id: editingId } : { slug: draft.slug.trim().toLowerCase() }),
        label: draft.label.trim(),
        tagline: draft.tagline.trim() || null,
        priceInr: Number(draft.priceInr) || 0,
        // "" clears the sale; the API refuses a "was" below the price.
        mrpInr: draft.mrpInr.trim() === "" ? null : Number(draft.mrpInr),
        durationDays: draft.durationDays.trim() === "" ? null : Number(draft.durationDays),
        features: draft.featuresText.split("\n"),
        unlocksPremiumBaskets: draft.unlocksPremiumBaskets,
        aiQueriesPerMonth: Number(draft.aiQueriesPerMonth) || 0,
        communitiesOwned: Number(draft.communitiesOwned) || 0,
        paperBalanceCap: Number(draft.paperBalanceCap) || 0,
        isPurchasable: draft.isPurchasable,
        isActive: draft.isActive,
        badge: draft.badge.trim() || null,
        sortOrder: Number(draft.sortOrder) || 0,
      };
      const res = await fetch("/api/v1/admin/finuer-pro/plans", {
        method: editingId != null ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Save failed");
      setMsg(
        editingId != null
          ? `Saved “${payload.label}” — the pricing cards on /user/subscriptions update immediately.`
          : `Created “${payload.label}”.`,
      );
      cancelEdit();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(p: Plan) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/v1/admin/finuer-pro/plans", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, isActive: !p.isActive }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Update failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function deletePlan(p: Plan) {
    if (!confirm(`Delete “${p.label}” permanently? Switching it off is usually safer.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/admin/finuer-pro/plans?id=${p.id}`, { method: "DELETE" });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Delete failed");
      setMsg(`Deleted “${p.label}”.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  function beginPackEdit(pk: Pack) {
    setPackCreating(false);
    setPackEditingId(pk.id);
    setPackDraft(toPackDraft(pk));
    setError("");
    setMsg("");
  }

  function beginPackCreate() {
    setPackEditingId(null);
    setPackCreating(true);
    setPackDraft({ ...BLANK_PACK, sortOrder: String((packs.at(-1)?.sortOrder ?? 0) + 1) });
    setError("");
    setMsg("");
  }

  function cancelPackEdit() {
    setPackEditingId(null);
    setPackCreating(false);
    setPackDraft(BLANK_PACK);
  }

  async function savePack() {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const payload = {
        ...(packEditingId != null
          ? { id: packEditingId }
          : { slug: packDraft.slug.trim().toLowerCase() }),
        label: packDraft.label.trim(),
        tagline: packDraft.tagline.trim() || null,
        queries: Number(packDraft.queries) || 0,
        priceInr: Number(packDraft.priceInr) || 0,
        mrpInr: packDraft.mrpInr.trim() === "" ? null : Number(packDraft.mrpInr),
        isActive: packDraft.isActive,
        sortOrder: Number(packDraft.sortOrder) || 0,
      };
      const res = await fetch("/api/v1/admin/finuer-pro/ai-packs", {
        method: packEditingId != null ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Save failed");
      setMsg(
        packEditingId != null
          ? `Saved “${payload.label}” — the buy sheet updates immediately. Replies already bought keep the size and price they were sold at.`
          : `Created “${payload.label}”.`,
      );
      cancelPackEdit();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function togglePackActive(pk: Pack) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/v1/admin/finuer-pro/ai-packs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pk.id, isActive: !pk.isActive }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Update failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function deletePack(pk: Pack) {
    if (!confirm(`Delete “${pk.label}”? Replies already bought are unaffected.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/admin/finuer-pro/ai-packs?id=${pk.id}`, { method: "DELETE" });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Delete failed");
      setMsg(`Deleted “${pk.label}”.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  /** Hand a single user replies (or take them back with a negative number). */
  async function adjustCredits(target: { email?: string; userId?: number }, delta: number) {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/v1/admin/finuer-pro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "credits", ...target, delta }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not adjust replies");
      setMsg(
        `${delta > 0 ? "Added" : "Removed"} ${Math.abs(delta)} ${
          Math.abs(delta) === 1 ? "reply" : "replies"
        } — balance is now ${j.credits}.`,
      );
      if (target.email) setCreditEmail("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not adjust replies");
    } finally {
      setBusy(false);
    }
  }

  async function grant() {
    setBusy(true);
    setMsg("");
    setError("");
    try {
      const res = await fetch("/api/v1/admin/finuer-pro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "grant", email: email.trim(), planId: grantPlanId, days }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Grant failed");
      setMsg(`Granted ${j.planId} until ${new Date(j.expiresAt).toLocaleDateString("en-IN")}`);
      setEmail("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Grant failed");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(userId: number) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/v1/admin/finuer-pro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke", userId }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Revoke failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Revoke failed");
    } finally {
      setBusy(false);
    }
  }

  const editorOpen = creating || editingId != null;
  const isFreePlan = editingId != null && plans.find((p) => p.id === editingId)?.slug === "free";
  const purchasablePlans = plans.filter((p) => p.unlocksPremiumBaskets && p.isActive);
  const membersByPlan = new Map<string, number>();
  members.forEach((m) => {
    if (m.planId) membersByPlan.set(m.planId, (membersByPlan.get(m.planId) ?? 0) + 1);
  });

  return (
    <section>
      <div style={{ marginBottom: 20 }}>
        <h1 className="page-title">Finuer Pro Plans</h1>
        <p className="page-subtitle">
          Edit pricing, duration and the feature bullets shown to users — changes go live
          immediately, no redeploy. Users can subscribe themselves from Subscriptions; grant
          manually below when you need to.
        </p>
      </div>

      {!migrated && (
        <div
          style={{
            marginBottom: 14,
            padding: "12px 14px",
            borderRadius: 10,
            background: "rgba(245,158,11,0.12)",
            border: "1px solid rgba(245,158,11,0.35)",
            color: "#92400e",
            fontSize: 13,
          }}
        >
          <strong>Read-only.</strong> The <code>finuer_plans</code> table doesn&apos;t exist yet, so
          these are the built-in defaults. Run <code>npm run db:finuer-plans</code> (or{" "}
          <code>npx prisma db push</code>) to make them editable.
        </div>
      )}

      {error && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 10, background: "#fee2e2", color: "#991b1b", fontSize: 13 }}>
          {error}
        </div>
      )}
      {msg && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 10, background: "#d1fae5", color: "#047857", fontSize: 13 }}>
          {msg}
        </div>
      )}

      {/* ── Plan catalog ── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15 }}>Catalog ({plans.length})</h2>
        <button
          type="button"
          onClick={beginCreate}
          disabled={!migrated || busy}
          className="theme-btn-primary"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 36,
            padding: "0 14px",
            borderRadius: 8,
            border: "none",
            cursor: migrated ? "pointer" : "not-allowed",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <FiPlus size={14} /> New plan
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))",
          gap: 14,
          marginBottom: 28,
        }}
      >
        {plans.map((p) => {
          const live = membersByPlan.get(p.slug) ?? 0;
          return (
            <article
              key={p.id}
              style={{
                background: "var(--surface)",
                border: `1px solid ${p.isActive ? "var(--border)" : "rgba(148,163,184,0.5)"}`,
                borderRadius: 14,
                padding: 18,
                opacity: p.isActive ? 1 : 0.62,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "var(--surface-2)", color: "var(--text-muted)", fontFamily: "ui-monospace, monospace" }}>
                  {p.slug}
                </span>
                {p.badge && (
                  <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "rgba(245,158,11,0.14)", color: "#b45309" }}>
                    {p.badge}
                  </span>
                )}
                {!p.isActive && (
                  <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "rgba(148,163,184,0.2)", color: "var(--text-muted)" }}>
                    Hidden
                  </span>
                )}
                {p.unlocksPremiumBaskets && (
                  <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "rgba(16,185,129,0.12)", color: "#047857" }}>
                    Unlocks premium
                  </span>
                )}
              </div>

              <h3 style={{ margin: "0 0 2px", fontSize: 16 }}>{p.label}</h3>
              {p.tagline && (
                <p style={{ margin: "0 0 8px", fontSize: 11.5, color: "var(--text-muted)" }}>{p.tagline}</p>
              )}
              <p style={{ margin: "0 0 12px", fontSize: 22, fontWeight: 700, color: "var(--text)" }}>
                {/* The card mirrors what a buyer sees, so a mistyped "was"
                    price is caught here rather than on the pricing page. */}
                <SaleMarks price={p.priceInr} mrp={p.mrpInr} />
                ₹{p.priceInr.toLocaleString("en-IN")}
                {p.durationDays ? (
                  <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}> / {p.durationDays}d</span>
                ) : (
                  <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}> / forever</span>
                )}
              </p>

              <ul style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
                {p.features.length === 0 ? (
                  <li style={{ listStyle: "none", marginLeft: -18, fontStyle: "italic" }}>No features listed</li>
                ) : (
                  p.features.map((f, i) => <li key={`${f}-${i}`}>{f}</li>)
                )}
              </ul>

              {/* The bullets above are copy; these three are what the code
                  actually enforces, so they are worth showing side by side —
                  a plan whose card promises 99 replies and whose column says 3
                  is the failure this page exists to prevent. */}
              <dl
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr auto",
                  gap: "4px 10px",
                  margin: "0 0 12px",
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "var(--surface-2)",
                  fontSize: 11.5,
                }}
              >
                <dt style={{ color: "var(--text-muted)" }}>AI replies / month</dt>
                <dd style={{ margin: 0, fontWeight: 700, color: "var(--text)" }}>{p.aiQueriesPerMonth}</dd>
                <dt style={{ color: "var(--text-muted)" }}>Own communities</dt>
                <dd style={{ margin: 0, fontWeight: 700, color: "var(--text)" }}>{p.communitiesOwned}</dd>
                <dt style={{ color: "var(--text-muted)" }}>Paper balance</dt>
                <dd style={{ margin: 0, fontWeight: 700, color: "var(--text)" }}>{inr(p.paperBalanceCap)}</dd>
              </dl>

              <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, color: "var(--text-muted)", marginRight: "auto" }}>
                  {live} active member{live === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  onClick={() => beginEdit(p)}
                  disabled={!migrated || busy}
                  title="Edit plan"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "var(--text)" }}
                >
                  <FiEdit2 size={12} /> Edit
                </button>
                {p.slug !== "free" && (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleActive(p)}
                      disabled={!migrated || busy}
                      title={p.isActive ? "Hide from users" : "Show to users"}
                      style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "var(--text)" }}
                    >
                      {p.isActive ? "Hide" : "Show"}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePlan(p)}
                      disabled={!migrated || busy}
                      title="Delete plan"
                      style={{ display: "inline-flex", alignItems: "center", padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(239,68,68,0.35)", background: "rgba(239,68,68,0.08)", cursor: "pointer", color: "#b91c1c" }}
                    >
                      <FiTrash2 size={12} />
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* ── Editor ── */}
      {editorOpen && (
        <article
          style={{
            background: "var(--surface)",
            border: "1px solid rgba(14,165,233,0.4)",
            borderRadius: 14,
            padding: 18,
            marginBottom: 28,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 15 }}>
              {creating ? "New plan" : `Editing “${draft.label}”`}
            </h2>
            <button
              type="button"
              onClick={cancelEdit}
              aria-label="Close editor"
              style={{ display: "inline-flex", padding: 6, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", cursor: "pointer", color: "var(--text-muted)" }}
            >
              <FiX size={14} />
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))", gap: 12, marginBottom: 12 }}>
            {creating && (
              <label style={labelStyle}>
                Slug (permanent id)
                <input
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  placeholder="pro_quarterly"
                  style={inputStyle}
                />
              </label>
            )}
            <label style={labelStyle}>
              Label
              <input
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                placeholder="Finuer Pro · Quarterly"
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Price (₹) — what they pay
              <input
                type="number"
                min={0}
                step="1"
                value={draft.priceInr}
                onChange={(e) => setDraft({ ...draft, priceInr: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Was (₹) — blank for no sale
              <input
                type="number"
                min={0}
                step="1"
                value={draft.mrpInr}
                onChange={(e) => setDraft({ ...draft, mrpInr: e.target.value })}
                placeholder="2499"
                style={inputStyle}
              />
              <SaleHint price={draft.priceInr} mrp={draft.mrpInr} />
            </label>
            <label style={labelStyle}>
              Duration (days) — blank = no expiry
              <input
                type="number"
                min={1}
                value={draft.durationDays}
                onChange={(e) => setDraft({ ...draft, durationDays: e.target.value })}
                placeholder="90"
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Badge (optional)
              <input
                value={draft.badge}
                onChange={(e) => setDraft({ ...draft, badge: e.target.value })}
                placeholder="Best value"
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Sort order
              <input
                type="number"
                value={draft.sortOrder}
                onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })}
                style={inputStyle}
              />
            </label>
          </div>

          {/* What's inside the plan — the enforced numbers, not the copy. */}
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: "var(--surface-2)",
              marginBottom: 12,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 2, color: "var(--text)" }}>
              What&apos;s inside this plan
            </div>
            <p style={{ margin: "0 0 10px", fontSize: 11.5, color: "var(--text-muted)" }}>
              Enforced live — a user on this plan is held to these the moment you save. Write the
              same numbers into the bullets above, or the pricing card will promise something the
              app refuses.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(160px, 100%), 1fr))",
                gap: 12,
              }}
            >
              <label style={labelStyle}>
                AI replies per month
                <input
                  type="number"
                  min={0}
                  value={draft.aiQueriesPerMonth}
                  onChange={(e) => setDraft({ ...draft, aiQueriesPerMonth: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                Communities they can own
                <input
                  type="number"
                  min={0}
                  value={draft.communitiesOwned}
                  onChange={(e) => setDraft({ ...draft, communitiesOwned: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                Paper-trading cap (₹)
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={draft.paperBalanceCap}
                  onChange={(e) => setDraft({ ...draft, paperBalanceCap: e.target.value })}
                  style={inputStyle}
                />
              </label>
            </div>
          </div>

          <label style={{ ...labelStyle, marginBottom: 12 }}>
            Tagline (one line under the title)
            <input
              value={draft.tagline}
              onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
              placeholder="Full access, billed quarterly"
              style={inputStyle}
            />
          </label>

          <label style={{ ...labelStyle, marginBottom: 12 }}>
            Features — one bullet per line (max 20)
            <textarea
              value={draft.featuresText}
              onChange={(e) => setDraft({ ...draft, featuresText: e.target.value })}
              rows={6}
              placeholder={"Everything in Free\nPremium Finuer Baskets\nPro-only competitions"}
              style={{ ...inputStyle, height: "auto", padding: 10, lineHeight: 1.6, resize: "vertical", fontFamily: "inherit" }}
            />
          </label>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 16 }}>
            {(
              [
                ["unlocksPremiumBaskets", "Unlocks premium baskets & Pro competitions"],
                ["isPurchasable", "Users can buy this plan"],
                ["isActive", "Visible to users"],
              ] as const
            ).map(([key, text]) => (
              <label
                key={key}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  fontSize: 12.5,
                  color: isFreePlan ? "var(--text-muted)" : "var(--text)",
                  cursor: isFreePlan ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={draft[key]}
                  disabled={isFreePlan}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                />
                {text}
              </label>
            ))}
          </div>

          {isFreePlan && (
            <p style={{ margin: "0 0 14px", fontSize: 11.5, color: "var(--text-muted)" }}>
              The Free baseline is what every non-Pro user falls back to, so its three switches are
              locked. Its label, price, feature bullets and allowances are all editable — changing
              &ldquo;AI replies per month&rdquo; here changes it for every Basic user.
            </p>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={savePlan}
              disabled={busy || !draft.label.trim() || (creating && !draft.slug.trim())}
              className="theme-btn-primary"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 38, padding: "0 18px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600 }}
            >
              <FiCheck size={14} /> {busy ? "Saving…" : creating ? "Create plan" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={busy}
              style={{ height: 38, padding: "0 16px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "var(--text)" }}
            >
              Cancel
            </button>
          </div>
        </article>
      )}

      {/* ── AI top-up packs ── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 6,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15 }}>AI top-up packs ({packs.length})</h2>
        <button
          type="button"
          onClick={beginPackCreate}
          disabled={!packsMigrated || busy}
          className="theme-btn-primary"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 36,
            padding: "0 14px",
            borderRadius: 8,
            border: "none",
            cursor: packsMigrated ? "pointer" : "not-allowed",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <FiPlus size={14} /> New pack
        </button>
      </div>
      <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--text-muted)" }}>
        Sold when a user runs out of their monthly replies. Bought replies sit on top of the plan
        allowance, are spent only after it, and don&apos;t expire at month end.
      </p>

      {!packsMigrated && (
        <div
          style={{
            marginBottom: 14,
            padding: "12px 14px",
            borderRadius: 10,
            background: "rgba(245,158,11,0.12)",
            border: "1px solid rgba(245,158,11,0.35)",
            color: "#92400e",
            fontSize: 13,
          }}
        >
          The <code>ai_query_packs</code> table doesn&apos;t exist yet. Run{" "}
          <code>npm run db:plan-customisation</code> to start selling top-ups.
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(min(230px, 100%), 1fr))",
          gap: 14,
          marginBottom: 14,
        }}
      >
        {packs.length === 0 && packsMigrated && (
          <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>
            No packs yet — users who run out just wait for the 1st.
          </p>
        )}
        {packs.map((pk) => (
          <article
            key={pk.id}
            style={{
              background: "var(--surface)",
              border: `1px solid ${pk.isActive ? "var(--border)" : "rgba(148,163,184,0.5)"}`,
              borderRadius: 14,
              padding: 16,
              opacity: pk.isActive ? 1 : 0.62,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  color: "var(--text-muted)",
                  fontFamily: "ui-monospace, monospace",
                }}
              >
                {pk.slug}
              </span>
              {!pk.isActive && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "rgba(148,163,184,0.2)",
                    color: "var(--text-muted)",
                  }}
                >
                  Not on sale
                </span>
              )}
            </div>

            <h3 style={{ margin: "0 0 2px", fontSize: 15 }}>{pk.label}</h3>
            {pk.tagline && (
              <p style={{ margin: "0 0 8px", fontSize: 11.5, color: "var(--text-muted)" }}>{pk.tagline}</p>
            )}
            <p style={{ margin: "0 0 2px", fontSize: 20, fontWeight: 700, color: "var(--text)" }}>
              <SaleMarks price={pk.priceInr} mrp={pk.mrpInr} />
              {inr(pk.priceInr)}
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>
                {" "}
                / {pk.queries} replies
              </span>
            </p>
            {/* The per-reply figure is what makes a bigger pack look like the
                better buy — worth seeing while pricing it, not after. */}
            <p style={{ margin: "0 0 12px", fontSize: 11, color: "var(--text-muted)" }}>
              {pk.queries > 0 ? `₹${(pk.priceInr / pk.queries).toFixed(2)} per reply` : "—"}
            </p>

            <div style={{ marginTop: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => beginPackEdit(pk)}
                disabled={busy}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text)",
                }}
              >
                <FiEdit2 size={12} /> Edit
              </button>
              <button
                type="button"
                onClick={() => togglePackActive(pk)}
                disabled={busy}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text)",
                }}
              >
                {pk.isActive ? "Hide" : "Sell"}
              </button>
              <button
                type="button"
                onClick={() => deletePack(pk)}
                disabled={busy}
                title="Delete pack"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "6px 8px",
                  borderRadius: 8,
                  border: "1px solid rgba(239,68,68,0.35)",
                  background: "rgba(239,68,68,0.08)",
                  cursor: "pointer",
                  color: "#b91c1c",
                }}
              >
                <FiTrash2 size={12} />
              </button>
            </div>
          </article>
        ))}
      </div>

      {(packCreating || packEditingId != null) && (
        <article
          style={{
            background: "var(--surface)",
            border: "1px solid rgba(14,165,233,0.4)",
            borderRadius: 14,
            padding: 18,
            marginBottom: 28,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 14,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 15 }}>
              {packCreating ? "New top-up pack" : `Editing “${packDraft.label}”`}
            </h2>
            <button
              type="button"
              onClick={cancelPackEdit}
              aria-label="Close pack editor"
              style={{
                display: "inline-flex",
                padding: 6,
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface-2)",
                cursor: "pointer",
                color: "var(--text-muted)",
              }}
            >
              <FiX size={14} />
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(170px, 100%), 1fr))",
              gap: 12,
              marginBottom: 12,
            }}
          >
            {packCreating && (
              <label style={labelStyle}>
                Slug (permanent id)
                <input
                  value={packDraft.slug}
                  onChange={(e) => setPackDraft({ ...packDraft, slug: e.target.value })}
                  placeholder="ai-50"
                  style={inputStyle}
                />
              </label>
            )}
            <label style={labelStyle}>
              Label
              <input
                value={packDraft.label}
                onChange={(e) => setPackDraft({ ...packDraft, label: e.target.value })}
                placeholder="50 extra replies"
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Replies in the pack
              <input
                type="number"
                min={1}
                value={packDraft.queries}
                onChange={(e) => setPackDraft({ ...packDraft, queries: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Price (₹) — what they pay
              <input
                type="number"
                min={0}
                value={packDraft.priceInr}
                onChange={(e) => setPackDraft({ ...packDraft, priceInr: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Was (₹) — blank for no sale
              <input
                type="number"
                min={0}
                value={packDraft.mrpInr}
                onChange={(e) => setPackDraft({ ...packDraft, mrpInr: e.target.value })}
                placeholder="499"
                style={inputStyle}
              />
              <SaleHint price={packDraft.priceInr} mrp={packDraft.mrpInr} />
            </label>
            <label style={labelStyle}>
              Sort order
              <input
                type="number"
                value={packDraft.sortOrder}
                onChange={(e) => setPackDraft({ ...packDraft, sortOrder: e.target.value })}
                style={inputStyle}
              />
            </label>
          </div>

          <label style={{ ...labelStyle, marginBottom: 12 }}>
            Tagline (one line on the buy sheet)
            <input
              value={packDraft.tagline}
              onChange={(e) => setPackDraft({ ...packDraft, tagline: e.target.value })}
              placeholder="Enough for a busy week"
              style={inputStyle}
            />
          </label>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              fontSize: 12.5,
              color: "var(--text)",
              cursor: "pointer",
              marginBottom: 16,
            }}
          >
            <input
              type="checkbox"
              checked={packDraft.isActive}
              onChange={(e) => setPackDraft({ ...packDraft, isActive: e.target.checked })}
            />
            On sale
          </label>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={savePack}
              disabled={
                busy ||
                !packDraft.label.trim() ||
                !Number(packDraft.queries) ||
                (packCreating && !packDraft.slug.trim())
              }
              className="theme-btn-primary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                height: 38,
                padding: "0 18px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              <FiCheck size={14} /> {busy ? "Saving…" : packCreating ? "Create pack" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={cancelPackEdit}
              disabled={busy}
              style={{
                height: 38,
                padding: "0 16px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface-2)",
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                color: "var(--text)",
              }}
            >
              Cancel
            </button>
          </div>
        </article>
      )}

      {/* ── Manual grant ── */}
      <article style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 18, marginBottom: 24 }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 15 }}>Grant Finuer Pro manually</h2>
        <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--text-muted)" }}>
          For comps, support cases and testing. Users can subscribe themselves from
          Subscriptions &amp; Purchases.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
          <label style={{ ...labelStyle, minWidth: 220 }}>
            User email
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.com"
              style={{ ...inputStyle, height: 38 }}
            />
          </label>
          <label style={{ ...labelStyle, minWidth: 190 }}>
            Plan
            <select
              value={grantPlanId}
              onChange={(e) => {
                setGrantPlanId(e.target.value);
                const p = plans.find((x) => x.slug === e.target.value);
                if (p?.durationDays) setDays(p.durationDays);
              }}
              style={{ ...inputStyle, height: 38 }}
            >
              {purchasablePlans.length === 0 && <option value="">No Pro plans available</option>}
              {purchasablePlans.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...labelStyle, width: 100 }}>
            Days
            <input
              type="number"
              min={1}
              value={days}
              onChange={(e) => setDays(Number(e.target.value) || 30)}
              style={{ ...inputStyle, height: 38 }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !email.trim() || !grantPlanId}
            onClick={grant}
            className="theme-btn-primary"
            style={{ height: 38, padding: "0 16px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600 }}
          >
            {busy ? "Saving…" : "Grant Pro"}
          </button>
        </div>
      </article>

      {/* ── Per-user access ── */}
      <UserAccessPanel />

      {/* ── Per-user AI replies ── */}
      <article
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 14,
          padding: 18,
          marginBottom: 24,
        }}
      >
        <h2 style={{ margin: "0 0 4px", fontSize: 15 }}>Give a user extra AI replies</h2>
        <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--text-muted)" }}>
          The same credits a top-up pack grants, handed out directly — for goodwill, support cases
          or a purchase that went wrong. A negative number takes them back. Works for Basic users
          too, who never appear in the Pro list below.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
          <label style={{ ...labelStyle, minWidth: 220 }}>
            User email
            <input
              value={creditEmail}
              onChange={(e) => setCreditEmail(e.target.value)}
              placeholder="user@example.com"
              style={{ ...inputStyle, height: 38 }}
            />
          </label>
          <label style={{ ...labelStyle, width: 120 }}>
            Replies
            <input
              type="number"
              value={creditDelta}
              onChange={(e) => setCreditDelta(e.target.value)}
              style={{ ...inputStyle, height: 38 }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !creditEmail.trim() || !Number(creditDelta)}
            onClick={() => adjustCredits({ email: creditEmail.trim() }, Number(creditDelta))}
            className="theme-btn-primary"
            style={{
              height: 38,
              padding: "0 16px",
              borderRadius: 8,
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {busy ? "Saving…" : Number(creditDelta) < 0 ? "Remove replies" : "Add replies"}
          </button>
        </div>
      </article>

      {/* ── Active members ── */}
      <article style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Active Pro members ({members.length})</h2>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "var(--text-muted)", textAlign: "left", fontSize: 11 }}>
                <th style={{ padding: "10px 16px" }}>User</th>
                <th style={{ padding: "10px 16px" }}>Plan</th>
                <th style={{ padding: "10px 16px" }}>Expires</th>
                <th style={{ padding: "10px 16px" }}>Extra replies</th>
                <th style={{ padding: "10px 16px" }} />
              </tr>
            </thead>
            <tbody>
              {members.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>
                    No active Pro grants yet.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.userId} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ fontWeight: 600 }}>{m.fullName}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{m.email}</div>
                    </td>
                    <td style={{ padding: "12px 16px" }}>{m.planLabel}</td>
                    <td style={{ padding: "12px 16px" }}>
                      {m.expiresAt ? new Date(m.expiresAt).toLocaleDateString("en-IN") : "—"}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontWeight: 700, minWidth: 24 }}>{m.credits}</span>
                        {/* +10 covers the common case in one tap; the form
                            above handles anything else. */}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => adjustCredits({ userId: m.userId }, 10)}
                          title="Add 10 replies"
                          style={{
                            padding: "4px 8px",
                            borderRadius: 7,
                            border: "1px solid var(--border)",
                            background: "var(--surface-2)",
                            cursor: "pointer",
                            fontSize: 11,
                            fontWeight: 700,
                            color: "var(--text)",
                          }}
                        >
                          +10
                        </button>
                      </div>
                    </td>
                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => revoke(m.userId)}
                        style={{
                          padding: "6px 10px",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          background: "var(--surface-2)",
                          cursor: "pointer",
                          fontSize: 12,
                          fontWeight: 600,
                          color: "var(--text)",
                        }}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
