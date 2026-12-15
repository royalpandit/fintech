import type { PostAccessType } from "@/lib/post-access";

/**
 * The badge marks what is behind a paywall, and nothing else.
 *
 * "FREE" sat on every free post in the feed — which is nearly all of them — so
 * it told a reader nothing they could act on while taking the eye away from the
 * post itself. A label that appears on everything carries no information. Only
 * "PREMIUM" does: it says this one is different.
 */
export default function PostAccessBadge({ type }: { type: PostAccessType | string }) {
  if (type !== "paid") return null;
  return <span className="post-access-badge post-access-badge-premium">PREMIUM</span>;
}
