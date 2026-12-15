/*
 * The basket against its benchmark, small enough to sit on a card.
 *
 * A card that shows only a number asks the reader to take it on trust; the
 * shape of how it got there is what makes one basket worth opening over
 * another. So this is the same comparison as the detail chart — percent return
 * since inception, both series from the same day — with everything a reader
 * cannot use at this size removed: no axes, no grid, no hover. The card's own
 * figures carry the identity, and the two colours match the big chart, so a
 * reader who opens one recognises the other.
 *
 * Colours are the pair validated for both themes: #0284C7 and #D97706 clear the
 * lightness band, chroma floor, colour-vision separation and 3:1 contrast
 * against the light and the dark surface alike.
 */

const BASKET_COLOR = "#0284C7";
const BENCH_COLOR = "#D97706";

export type SparkPoint = { date: string; basket: number | null; benchmark: number | null };

const W = 300;
const H = 56;
const PAD = 3;

export default function BasketSparkline({
  rows,
  benchmarkName,
}: {
  rows: SparkPoint[];
  benchmarkName?: string | null;
}) {
  const points = rows.filter((r) => r.basket != null || r.benchmark != null);
  // One session is a dot, not a trend. Below two points the card simply shows
  // its numbers, which is better than a line implying a history.
  if (points.length < 2) return null;

  const values: number[] = [0];
  for (const p of points) {
    if (p.basket != null) values.push(p.basket);
    if (p.benchmark != null) values.push(p.benchmark);
  }
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 0.5) {
    min -= 0.5;
    max += 0.5;
  }

  const x = (i: number) => PAD + (i / (points.length - 1)) * (W - PAD * 2);
  const y = (v: number) => PAD + (1 - (v - min) / (max - min)) * (H - PAD * 2);

  /* A gap in a series breaks the line rather than being bridged: a straight
     segment across missing sessions draws days that never happened. */
  const pathFor = (pick: (p: SparkPoint) => number | null) => {
    const out: string[] = [];
    let open = false;
    points.forEach((p, i) => {
      const v = pick(p);
      if (v == null) {
        open = false;
        return;
      }
      out.push(`${open ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      open = true;
    });
    return out.join(" ");
  };

  const basketPath = pathFor((p) => p.basket);
  const benchPath = pathFor((p) => p.benchmark);
  const last = points[points.length - 1]!;
  const lastBasket = last.basket;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      style={{ width: "100%", height: 56, display: "block" }}
      role="img"
      aria-label={
        `Return since inception over ${points.length} sessions` +
        (benchmarkName ? `, against ${benchmarkName}` : "")
      }
    >
      {/* Zero: the line between making money and losing it, and the only
          reference worth drawing at this size. */}
      {0 >= min && 0 <= max && (
        <line
          x1={PAD}
          x2={W - PAD}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--border)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      )}

      {/* The benchmark recedes — it is the thing being beaten, not the subject. */}
      {benchPath && (
        <path
          d={benchPath}
          fill="none"
          stroke={BENCH_COLOR}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          strokeLinecap="round"
          opacity={0.85}
        />
      )}
      {basketPath && (
        <path
          d={basketPath}
          fill="none"
          stroke={BASKET_COLOR}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {lastBasket != null && (
        <circle cx={x(points.length - 1)} cy={y(lastBasket)} r={2.6} fill={BASKET_COLOR} />
      )}
    </svg>
  );
}
