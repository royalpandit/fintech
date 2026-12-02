import { FiAward } from "react-icons/fi";

/*
 * Activity on Finuer, counted.
 *
 * This card used to promise something it no longer controls: "reach 100 to top
 * up beyond ₹5,00,000". The paper-money ceiling is the plan's now — ₹5 lakh on
 * Basic, ₹20 lakh on Pro — so a progress bar toward an unlock, a lock icon and
 * a score out of 100 would all be describing a gate that is gone. What is left
 * is true and still worth showing: how much the member has posted and
 * interacted, and what each action counted for.
 */
export default function FinuerScoreCard({
  score,
  breakdown,
}: {
  score: number;
  breakdown: { label: string; count: number; points: number }[];
}) {

  return (
    <article
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 14,
        padding: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <FiAward size={18} style={{ color: "#f59e0b" }} />
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--text)" }}>
          Finuer Score
        </h2>
        <span
          style={{
            marginLeft: "auto",
            fontSize: 22,
            fontWeight: 700,
            color: "var(--text)",
            letterSpacing: -0.5,
          }}
        >
          {score}
        </span>
      </div>

      <p style={{ margin: "0 0 14px", fontSize: 12, color: "var(--text-muted)" }}>
        Points earned by posting, commenting and interacting on Finuer.
      </p>

      {/* Breakdown of how the score is earned */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
          gap: 10,
        }}
      >
        {breakdown.map((b) => (
          <div
            key={b.label}
            style={{
              background: "var(--surface-2)",
              borderRadius: 10,
              padding: "10px 12px",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 2 }}>{b.label}</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>
              {b.count}
              <span style={{ fontSize: 11, fontWeight: 600, color: "#0ea5e9" }}> · +{b.points}</span>
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}
