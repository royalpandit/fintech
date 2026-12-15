"use client";

import { useCallback, useEffect, useState } from "react";
import { FiSearch, FiCheck, FiRotateCcw } from "react-icons/fi";

/*
 * Per-user access, on the same page as the plans it makes exceptions to.
 *
 * Look a user up by email; see the plan they hold, what that plan allows, and
 * what they are actually held to. Each field is either "follow the plan" or a
 * number of its own — blanking it hands the user back to the plan, which is the
 * behaviour that keeps a later repricing flowing through to them.
 */

type Limits = {
  communitiesOwned: number;
  aiQueriesPerMonth: number;
  paperBalanceCap: number;
  premiumBaskets: boolean;
};

type Overridden = Partial<Record<keyof Limits, true>>;

type AccessView = {
  user: { id: number; fullName: string; email: string; role: string; status: string };
  plan: { id: string; label: string; isPro: boolean; expiresAt: string | null; limits: Limits };
  effective: Limits;
  overridden: Overridden;
  override: {
    aiQueriesPerMonth: number | null;
    communitiesOwned: number | null;
    paperBalanceCap: number | null;
    premiumBaskets: boolean | null;
    note: string | null;
    updatedAt: string;
  } | null;
  usage: { aiUsedThisMonth: number; aiQueryCredits: number; communitiesOwned: number };
};

type OverrideRow = {
  userId: number;
  fullName: string;
  email: string;
  aiQueriesPerMonth: number | null;
  communitiesOwned: number | null;
  paperBalanceCap: number | null;
  premiumBaskets: boolean | null;
  note: string | null;
  updatedAt: string;
};

/** "" = follow the plan; anything else is this user's own number. */
type Draft = {
  aiQueriesPerMonth: string;
  communitiesOwned: string;
  paperBalanceCap: string;
  premiumBaskets: "plan" | "yes" | "no";
  note: string;
};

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

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN")}`;
}

function draftFrom(v: AccessView): Draft {
  return {
    aiQueriesPerMonth: v.override?.aiQueriesPerMonth == null ? "" : String(v.override.aiQueriesPerMonth),
    communitiesOwned: v.override?.communitiesOwned == null ? "" : String(v.override.communitiesOwned),
    paperBalanceCap: v.override?.paperBalanceCap == null ? "" : String(v.override.paperBalanceCap),
    premiumBaskets:
      v.override?.premiumBaskets == null ? "plan" : v.override.premiumBaskets ? "yes" : "no",
    note: v.override?.note ?? "",
  };
}

export default function UserAccessPanel() {
  const [email, setEmail] = useState("");
  const [view, setView] = useState<AccessView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rows, setRows] = useState<OverrideRow[]>([]);
  const [migrated, setMigrated] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const loadRows = useCallback(async () => {
    const res = await fetch("/api/v1/admin/user-access");
    const j = await res.json();
    if (j.ok || j.status) {
      setRows(j.overrides ?? []);
      setMigrated(j.migrated !== false);
    }
  }, []);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const lookup = useCallback(async (target: { email?: string; userId?: number }) => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const q = target.userId != null ? `userId=${target.userId}` : `email=${encodeURIComponent(target.email ?? "")}`;
      const res = await fetch(`/api/v1/admin/user-access?${q}`);
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "User not found");
      setView(j as AccessView);
      setDraft(draftFrom(j as AccessView));
      setMigrated(j.migrated !== false);
    } catch (e) {
      setView(null);
      setDraft(null);
      setError(e instanceof Error ? e.message : "User not found");
    } finally {
      setBusy(false);
    }
  }, []);

  async function save() {
    if (!view || !draft) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/v1/admin/user-access", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: view.user.id,
          // "" means follow the plan, which the API reads as null.
          aiQueriesPerMonth: draft.aiQueriesPerMonth.trim() === "" ? null : Number(draft.aiQueriesPerMonth),
          communitiesOwned: draft.communitiesOwned.trim() === "" ? null : Number(draft.communitiesOwned),
          paperBalanceCap: draft.paperBalanceCap.trim() === "" ? null : Number(draft.paperBalanceCap),
          premiumBaskets: draft.premiumBaskets === "plan" ? null : draft.premiumBaskets === "yes",
          note: draft.note.trim() || null,
        }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not save");
      setView(j as AccessView);
      setDraft(draftFrom(j as AccessView));
      setMsg(`Saved — ${view.user.email} is held to these from their next request.`);
      await loadRows();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function clearAll(userId: number, label: string) {
    if (!confirm(`Put ${label} back on their plan entirely?`)) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/v1/admin/user-access", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, clearAll: true }),
      });
      const j = await res.json();
      if (!(j.ok || j.status)) throw new Error(j.error || "Could not clear");
      if (view?.user.id === userId) {
        setView(j as AccessView);
        setDraft(draftFrom(j as AccessView));
      }
      setMsg(`${label} now follows their plan.`);
      await loadRows();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not clear");
    } finally {
      setBusy(false);
    }
  }

  const planLimits = view?.plan.limits;

  return (
    <article
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 14,
        padding: 18,
        marginBottom: 24,
      }}
    >
      <h2 style={{ margin: "0 0 4px", fontSize: 15 }}>Per-user access</h2>
      <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--text-muted)" }}>
        Exceptions to a plan, one account at a time. Leave a field blank and the user follows their
        plan — including any later repricing. Fill it in and that one number is theirs.
      </p>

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
          The <code>user_access_overrides</code> table doesn&apos;t exist yet. Run{" "}
          <code>npm run db:user-access</code> to start setting exceptions.
        </div>
      )}

      {error && (
        <p style={{ margin: "0 0 12px", padding: "10px 14px", borderRadius: 10, background: "#fee2e2", color: "#991b1b", fontSize: 13 }}>
          {error}
        </p>
      )}
      {msg && (
        <p style={{ margin: "0 0 12px", padding: "10px 14px", borderRadius: 10, background: "#d1fae5", color: "#047857", fontSize: 13 }}>
          {msg}
        </p>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end", marginBottom: 16 }}>
        <label style={{ ...labelStyle, minWidth: 240 }}>
          User email
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && email.trim()) void lookup({ email: email.trim() });
            }}
            placeholder="user@example.com"
            style={{ ...inputStyle, height: 38 }}
          />
        </label>
        <button
          type="button"
          disabled={busy || !email.trim()}
          onClick={() => void lookup({ email: email.trim() })}
          className="theme-btn-primary"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 38,
            padding: "0 16px",
            borderRadius: 8,
            border: "none",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          <FiSearch size={14} /> {busy ? "Looking…" : "Look up"}
        </button>
      </div>

      {view && draft && planLimits && (
        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "baseline", marginBottom: 12 }}>
            <strong style={{ fontSize: 14 }}>{view.user.fullName}</strong>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{view.user.email}</span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 999,
                background: view.plan.isPro ? "rgba(16,185,129,0.12)" : "var(--surface-2)",
                color: view.plan.isPro ? "#047857" : "var(--text-muted)",
              }}
            >
              {view.plan.label}
            </span>
            {view.user.status !== "active" && (
              <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "rgba(239,68,68,0.12)", color: "#b91c1c" }}>
                {view.user.status}
              </span>
            )}
          </div>

          {/* Where they stand, before any of the fields below are touched. */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 100%), 1fr))",
              gap: 10,
              marginBottom: 14,
            }}
          >
            {(
              [
                [
                  "AI replies",
                  `${view.usage.aiUsedThisMonth} / ${view.effective.aiQueriesPerMonth} used`,
                  view.usage.aiQueryCredits > 0 ? `+${view.usage.aiQueryCredits} bought` : null,
                  Boolean(view.overridden.aiQueriesPerMonth),
                ],
                [
                  "Communities",
                  `${view.usage.communitiesOwned} / ${view.effective.communitiesOwned} owned`,
                  null,
                  Boolean(view.overridden.communitiesOwned),
                ],
                [
                  "Paper cap",
                  inr(view.effective.paperBalanceCap),
                  null,
                  Boolean(view.overridden.paperBalanceCap),
                ],
                [
                  "Premium baskets",
                  view.effective.premiumBaskets ? "Unlocked" : "Locked",
                  null,
                  Boolean(view.overridden.premiumBaskets),
                ],
              ] as [string, string, string | null, boolean][]
            ).map(([title, value, extra, isOverride]) => (
              <div
                key={title}
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "var(--surface-2)",
                  border: isOverride ? "1px solid rgba(14,165,233,0.45)" : "1px solid transparent",
                }}
              >
                <div style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>
                  {title}
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginTop: 2 }}>{value}</div>
                {extra && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{extra}</div>}
                <div style={{ fontSize: 10.5, color: isOverride ? "#0284C7" : "var(--text-muted)", marginTop: 3, fontWeight: 600 }}>
                  {isOverride ? "Set for this user" : "From the plan"}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(170px, 100%), 1fr))",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <label style={labelStyle}>
              AI replies / month
              <input
                type="number"
                min={0}
                value={draft.aiQueriesPerMonth}
                onChange={(e) => setDraft({ ...draft, aiQueriesPerMonth: e.target.value })}
                placeholder={`Plan: ${planLimits.aiQueriesPerMonth}`}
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
                placeholder={`Plan: ${planLimits.communitiesOwned}`}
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
                placeholder={`Plan: ${planLimits.paperBalanceCap}`}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Premium baskets
              <select
                value={draft.premiumBaskets}
                onChange={(e) =>
                  setDraft({ ...draft, premiumBaskets: e.target.value as Draft["premiumBaskets"] })
                }
                style={inputStyle}
              >
                <option value="plan">
                  Follow the plan ({planLimits.premiumBaskets ? "unlocked" : "locked"})
                </option>
                <option value="yes">Unlocked for this user</option>
                <option value="no">Locked for this user</option>
              </select>
            </label>
          </div>

          <label style={{ ...labelStyle, marginBottom: 14 }}>
            Why (for the next admin who reads this — never shown to the user)
            <input
              value={draft.note}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              placeholder="Support case #412 — paper cap raised for a demo"
              style={inputStyle}
            />
          </label>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={save}
              disabled={busy || !migrated}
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
              <FiCheck size={14} /> {busy ? "Saving…" : "Save access"}
            </button>
            {view.override && (
              <button
                type="button"
                onClick={() => clearAll(view.user.id, view.user.email)}
                disabled={busy}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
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
                <FiRotateCcw size={13} /> Back to the plan
              </button>
            )}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div style={{ marginTop: 18, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
          <h3 style={{ margin: "0 0 2px", fontSize: 13 }}>Accounts with an exception ({rows.length})</h3>
          <p style={{ margin: "0 0 10px", fontSize: 11.5, color: "var(--text-muted)" }}>
            Worth a read now and then — an exception set for a support case tends to outlive it.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ color: "var(--text-muted)", textAlign: "left", fontSize: 11 }}>
                  <th style={{ padding: "8px 12px" }}>User</th>
                  <th style={{ padding: "8px 12px" }}>Set for them</th>
                  <th style={{ padding: "8px 12px" }}>Why</th>
                  <th style={{ padding: "8px 12px" }} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const bits = [
                    r.aiQueriesPerMonth != null ? `${r.aiQueriesPerMonth} replies` : null,
                    r.communitiesOwned != null ? `${r.communitiesOwned} communities` : null,
                    r.paperBalanceCap != null ? inr(r.paperBalanceCap) : null,
                    r.premiumBaskets != null
                      ? r.premiumBaskets
                        ? "premium unlocked"
                        : "premium locked"
                      : null,
                  ].filter(Boolean);
                  return (
                    <tr key={r.userId} style={{ borderTop: "1px solid var(--border)" }}>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontWeight: 600 }}>{r.fullName}</div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{r.email}</div>
                      </td>
                      <td style={{ padding: "10px 12px" }}>{bits.join(" · ")}</td>
                      <td style={{ padding: "10px 12px", color: "var(--text-muted)" }}>{r.note ?? "—"}</td>
                      <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEmail(r.email);
                            void lookup({ userId: r.userId });
                          }}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 7,
                            border: "1px solid var(--border)",
                            background: "var(--surface-2)",
                            cursor: "pointer",
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "var(--text)",
                            marginRight: 6,
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => clearAll(r.userId, r.email)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 7,
                            border: "1px solid var(--border)",
                            background: "var(--surface-2)",
                            cursor: "pointer",
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "var(--text)",
                          }}
                        >
                          Clear
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </article>
  );
}
