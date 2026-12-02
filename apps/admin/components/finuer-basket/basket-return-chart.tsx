"use client";

import { useMemo, useRef, useState } from "react";

/*
 * The basket against its index, from the day the basket was created.
 *
 * Two series on one axis, because both are the same measure — percent return
 * since the same start date — which is the only honest way to put them beside
 * each other. The window table above answers "how did the last year go"; this
 * answers "how has this basket done since it was published", which is the only
 * span a subscriber could have acted on.
 *
 * Colours are one validated pair used in both themes: #0284C7 and #D97706 clear
 * the lightness band, chroma floor, CVD separation and 3:1 contrast against the
 * light and the dark surface alike. Text stays in the theme's ink tokens — the
 * dots carry identity, not the words.
 */

const BASKET_COLOR = "#0284C7";
const BENCH_COLOR = "#D97706";

export type DailyReturnPoint = {
  date: string;
  basket: number | null;
  benchmark: number | null;
};

const VIEW_W = 760;
const VIEW_H = 260;
const PAD = { top: 18, right: 20, bottom: 26, left: 44 };

const fmtPct = (n: number | null) =>
  n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;

const fmtDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "2-digit",
  });

export default function BasketReturnChart({
  rows,
  benchmarkName,
}: {
  rows: DailyReturnPoint[];
  benchmarkName: string | null;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const chart = useMemo(() => {
    const points = rows.filter((r) => r.basket != null || r.benchmark != null);
    if (points.length < 2) return null;

    const values: number[] = [0];
    for (const p of points) {
      if (p.basket != null) values.push(p.basket);
      if (p.benchmark != null) values.push(p.benchmark);
    }
    let min = Math.min(...values);
    let max = Math.max(...values);
    // A flat series would otherwise collapse onto one grid line.
    if (max - min < 0.5) {
      min -= 0.5;
      max += 0.5;
    }
    const padY = (max - min) * 0.08;
    min -= padY;
    max += padY;

    const plotW = VIEW_W - PAD.left - PAD.right;
    const plotH = VIEW_H - PAD.top - PAD.bottom;
    // Sessions are spaced evenly rather than by calendar date: the feed has no
    // bar for a weekend or a holiday, and spacing by date opens a gap on every
    // one of them.
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * plotW;
    const y = (v: number) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;

    /*
     * A break in a series — a day a holding had no bar — starts a new path
     * rather than being bridged. A straight line across a gap invents the
     * sessions it spans.
     */
    const pathFor = (pick: (p: DailyReturnPoint) => number | null) => {
      const segments: string[] = [];
      let current: string[] = [];
      points.forEach((p, i) => {
        const v = pick(p);
        if (v == null) {
          if (current.length > 1) segments.push(current.join(" "));
          current = [];
          return;
        }
        current.push(`${current.length ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      });
      if (current.length > 1) segments.push(current.join(" "));
      return segments.join(" ");
    };

    // Four date ticks at most; more than that and they collide at this width.
    const tickCount = Math.min(4, points.length);
    const ticks = Array.from({ length: tickCount }, (_, k) =>
      Math.round((k / (tickCount - 1)) * (points.length - 1)),
    );

    return {
      points,
      x,
      y,
      min,
      max,
      zeroY: y(0),
      basketPath: pathFor((p) => p.basket),
      benchPath: pathFor((p) => p.benchmark),
      ticks,
      last: points[points.length - 1],
    };
  }, [rows]);

  if (!chart) {
    return (
      <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
        The day-by-day comparison builds from the basket&apos;s creation date — there is not
        enough history yet.
      </p>
    );
  }

  const { points, x, y, zeroY, basketPath, benchPath, ticks, last } = chart;
  const active = hover == null ? null : points[hover];
  const benchLabel = benchmarkName ?? "Benchmark";

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    // Read the pointer in viewBox units so the hit test holds at any width.
    const vx = ((e.clientX - box.left) / box.width) * VIEW_W;
    const ratio = (vx - PAD.left) / (VIEW_W - PAD.left - PAD.right);
    const index = Math.round(ratio * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, index)));
  };

  return (
    <div>
      {/* Two series are never identified by colour alone, so the legend is not
          optional — and it carries the current figure, which is what the reader
          came for. */}
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 10, fontSize: 12 }}>
        {[
          { color: BASKET_COLOR, label: "This basket", value: last.basket },
          { color: BENCH_COLOR, label: benchLabel, value: last.benchmark },
        ].map((s) => (
          <span
            key={s.label}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--text-muted)" }}
          >
            <span style={{ width: 10, height: 10, borderRadius: 999, background: s.color, flexShrink: 0 }} />
            {s.label}
            <strong style={{ color: "var(--text)" }}>{fmtPct(s.value)}</strong>
          </span>
        ))}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="none"
        style={{ width: "100%", height: 260, display: "block", touchAction: "none" }}
        role="img"
        aria-label={
          `Return since creation over ${points.length} sessions, ${fmtDay(points[0].date)} to ` +
          `${fmtDay(last.date)}. This basket ${fmtPct(last.basket)}; ${benchLabel} ${fmtPct(last.benchmark)}.`
        }
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* Grid and axis labels stay recessive — scaffolding, not data. */}
        {[chart.max, (chart.max + chart.min) / 2, chart.min].map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={VIEW_W - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text x={PAD.left - 8} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--text-muted)">
              {v.toFixed(1)}%
            </text>
          </g>
        ))}

        {/* Zero: whether the basket is up at all, which no grid line says. */}
        {zeroY > PAD.top && zeroY < VIEW_H - PAD.bottom && (
          <line
            x1={PAD.left}
            x2={VIEW_W - PAD.right}
            y1={zeroY}
            y2={zeroY}
            stroke="var(--text-muted)"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.65}
          />
        )}

        {ticks.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={VIEW_H - 8}
            textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}
            fontSize={10}
            fill="var(--text-muted)"
          >
            {fmtDay(points[i].date)}
          </text>
        ))}

        <path
          d={benchPath}
          fill="none"
          stroke={BENCH_COLOR}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={basketPath}
          fill="none"
          stroke={BASKET_COLOR}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* End dots ringed in the surface colour, so the two stay apart where
            the lines cross. */}
        {last.benchmark != null && (
          <circle
            cx={x(points.length - 1)}
            cy={y(last.benchmark)}
            r={4}
            fill={BENCH_COLOR}
            stroke="var(--surface)"
            strokeWidth={2}
          />
        )}
        {last.basket != null && (
          <circle
            cx={x(points.length - 1)}
            cy={y(last.basket)}
            r={4}
            fill={BASKET_COLOR}
            stroke="var(--surface)"
            strokeWidth={2}
          />
        )}

        {active && hover != null && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={VIEW_H - PAD.bottom}
              stroke="var(--text-muted)"
              strokeWidth={1}
              opacity={0.5}
            />
            {active.benchmark != null && (
              <circle
                cx={x(hover)}
                cy={y(active.benchmark)}
                r={4.5}
                fill={BENCH_COLOR}
                stroke="var(--surface)"
                strokeWidth={2}
              />
            )}
            {active.basket != null && (
              <circle
                cx={x(hover)}
                cy={y(active.basket)}
                r={4.5}
                fill={BASKET_COLOR}
                stroke="var(--surface)"
                strokeWidth={2}
              />
            )}
          </g>
        )}
      </svg>

      {/* The read-out sits under the plot rather than floating over it: at this
          height a box beside the cursor covers the lines being compared. */}
      <div style={{ minHeight: 34, marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>
        {active ? (
          <span style={{ display: "inline-flex", gap: 14, flexWrap: "wrap" }}>
            <span style={{ color: "var(--text)", fontWeight: 600 }}>{fmtDay(active.date)}</span>
            <span>
              Basket <strong style={{ color: "var(--text)" }}>{fmtPct(active.basket)}</strong>
            </span>
            <span>
              {benchLabel} <strong style={{ color: "var(--text)" }}>{fmtPct(active.benchmark)}</strong>
            </span>
            {active.basket != null && active.benchmark != null && (
              <span>
                Difference{" "}
                <strong style={{ color: "var(--text)" }}>
                  {fmtPct(Math.round((active.basket - active.benchmark) * 100) / 100)}
                </strong>
              </span>
            )}
          </span>
        ) : (
          <span>
            {/* Named explicitly: the series only admits sessions whose close is
                final, so during market hours it ends at yesterday. */}
            {points.length} settled sessions since creation · as of {fmtDay(last.date)} · hover for
            any day
          </span>
        )}
      </div>
    </div>
  );
}
