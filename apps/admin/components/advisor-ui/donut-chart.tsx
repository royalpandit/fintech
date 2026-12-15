"use client";

import { useState } from "react";

type Slice = {
  label: string;
  value: number;
  color: string;
  detail?: string;
};

type Props = {
  slices: Slice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
};

export default function DonutChart({
  slices,
  size = 180,
  thickness = 28,
  centerLabel,
  centerValue,
}: Props) {
  const [active, setActive] = useState<number | null>(null);

  const total = slices.reduce((s, sl) => s + sl.value, 0);
  const radius = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;

  const activeSlice = active != null ? slices[active] : null;
  const centerTop = activeSlice ? activeSlice.label : centerLabel;
  const centerBottom = activeSlice
    ? `${((activeSlice.value / (total || 1)) * 100).toFixed(1)}%`
    : centerValue;

  return (
    /*
     * Wraps rather than squeezes.
     *
     * This was a two-column flex with a fixed-width ring and a legend on
     * whatever was left. In a narrow card that left about ninety pixels, and
     * the legend collapsed into itself: "11 posts" and "24.8%" printed on top
     * of each other, RELIANCE and HDFCBANK cut off mid-word. Below the legend's
     * own minimum the whole list now moves under the ring, where it has the
     * full width of the card.
     */
    <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ position: "relative", flexShrink: 0, maxWidth: "100%" }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          style={{ maxWidth: "100%", height: "auto" }}
        >
          <circle cx={cx} cy={cy} r={radius} fill="none" stroke="var(--surface-2)" strokeWidth={thickness} />
          {total > 0 &&
            slices.map((s, i) => {
              const fraction = s.value / total;
              const len = circumference * fraction;
              const dasharray = `${len} ${circumference - len}`;
              const rotation = (offset / total) * 360 - 90;
              offset += s.value;
              const isActive = active === i;
              const dim = active != null && !isActive;
              return (
                <circle
                  key={i}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={isActive ? thickness + 5 : thickness}
                  strokeDasharray={dasharray}
                  strokeDashoffset={0}
                  transform={`rotate(${rotation} ${cx} ${cy})`}
                  opacity={dim ? 0.35 : 1}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  style={{ transition: "opacity 0.15s, stroke-width 0.15s", cursor: "pointer" }}
                />
              );
            })}
        </svg>

        {(centerTop || centerBottom) && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              textAlign: "center",
              pointerEvents: "none",
            }}
          >
            {/* The hole is about half the ring wide; anything longer is
                truncated rather than spilling over the arcs. */}
            <div style={{ maxWidth: size * 0.56, overflow: "hidden" }}>
              {centerTop && (
                <div
                  style={{
                    fontSize: 10,
                    color: "var(--text-muted)",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={centerTop}
                >
                  {centerTop}
                </div>
              )}
              {centerBottom && (
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 600,
                    color: activeSlice ? activeSlice.color : "var(--text)",
                    letterSpacing: -0.5,
                    marginTop: 2,
                  }}
                >
                  {centerBottom}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: "none",
          // Grows to fill, but never narrower than a readable row — below this
          // it wraps to its own line instead.
          flex: "1 1 170px",
          minWidth: 150,
          fontSize: 12,
        }}
      >
        {slices.map((s, i) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          const isActive = active === i;
          return (
            <li
              key={i}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 8px",
                margin: "0 -8px",
                borderRadius: 8,
                background: isActive ? "var(--surface-2)" : "transparent",
                borderBottom: i === slices.length - 1 ? "none" : "1px dashed var(--border)",
                cursor: "pointer",
                transition: "background 0.12s",
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 999, background: s.color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* Truncated with the full name on hover: a cut-off "RELIANC"
                    is worse than an ellipsis, because it reads as a different
                    ticker. */}
                <div
                  style={{
                    fontWeight: 600,
                    color: "var(--text)",
                    fontSize: 12,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={s.label}
                >
                  {s.label}
                </div>
                {s.detail && (
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--text-muted)",
                      marginTop: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {s.detail}
                  </div>
                )}
              </div>
              {/* Never shrinks, never wraps — this is the column that was
                  landing on top of the row beside it. */}
              <span
                style={{
                  fontSize: 11,
                  color: "var(--text-muted)",
                  fontWeight: 700,
                  flexShrink: 0,
                  whiteSpace: "nowrap",
                  minWidth: 42,
                  textAlign: "right",
                }}
              >
                {pct.toFixed(1)}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
