/**
 * What something costs, and what it was being sold against.
 *
 * A sale is two numbers and a subtraction, which sounds too small to need a
 * module — until the same subtraction is written on the pricing page, the buy
 * sheet inside the chat and the admin preview, and one of them rounds the other
 * way. "80% OFF" beside a price that works out to 79% is the kind of thing a
 * reader notices and an advertising regulator asks about, so the arithmetic
 * lives in one place and every surface prints the same answer.
 *
 * Deliberately no "sale ends" handling here: an expiry that only the UI knows
 * about keeps selling at the old price the moment someone's clock is wrong.
 * When a sale should end, the admin changes the number.
 *
 * Client-safe — no imports, so a `"use client"` card can use it too.
 */

export type SalePrice = {
  /** What the buyer actually pays. */
  price: number;
  /** The struck-through figure, or null when there is no sale to show. */
  was: number | null;
  /** Whole-percent saving, 1–99. null when there is no sale. */
  percentOff: number | null;
  /** Rupees saved, for "you save ₹2,000". null when there is no sale. */
  saves: number | null;
};

/**
 * A sale is only a sale when the "was" price is genuinely higher.
 *
 * An MRP at or below the selling price is a data-entry slip, not a discount,
 * and showing "0% OFF" — or a strike-through on a bigger number — is worse than
 * showing nothing. Those cases come back as no sale at all.
 *
 * The percentage is floored rather than rounded: claiming 80% when the true
 * saving is 79.6% overstates it, and the understatement is the safe direction.
 */
export function salePrice(price: unknown, mrp: unknown): SalePrice {
  const p = Number(price);
  const m = mrp == null || mrp === "" ? NaN : Number(mrp);
  const safePrice = Number.isFinite(p) && p >= 0 ? p : 0;

  if (!Number.isFinite(m) || m <= safePrice || safePrice < 0) {
    return { price: safePrice, was: null, percentOff: null, saves: null };
  }

  const percentOff = Math.floor(((m - safePrice) / m) * 100);
  if (percentOff < 1) return { price: safePrice, was: null, percentOff: null, saves: null };

  return {
    price: safePrice,
    was: m,
    percentOff: Math.min(99, percentOff),
    saves: Math.round((m - safePrice) * 100) / 100,
  };
}

/** "₹4,999" — the form every rupee figure on these cards is quoted in. */
export function rupees(n: number): string {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}
