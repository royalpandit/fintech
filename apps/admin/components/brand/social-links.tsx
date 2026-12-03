import type { IconType } from "react-icons";
import {
  FaFacebookF,
  FaInstagram,
  FaLinkedinIn,
  FaRedditAlien,
  FaTelegram,
  FaXTwitter,
  FaYoutube,
} from "react-icons/fa6";
import { BRAND_NAME, BRAND_SOCIALS, type BrandSocialKey } from "@/lib/brand";

/*
 * One pack, not the closest icon from each.
 *
 * Font Awesome's brand set carries all seven; simple-icons has no LinkedIn mark
 * at all (LinkedIn asked for its removal), so mixing packs would have meant one
 * icon drawn on a different grid and weight from its neighbours.
 */
const ICONS: Record<BrandSocialKey, IconType> = {
  x: FaXTwitter,
  instagram: FaInstagram,
  youtube: FaYoutube,
  linkedin: FaLinkedinIn,
  facebook: FaFacebookF,
  reddit: FaRedditAlien,
  telegram: FaTelegram,
};

/**
 * The row of links to Finuer's own accounts.
 *
 * `className` keeps the styling with whatever surface renders it — the landing
 * footer passes its own `lp-social`, which already sizes and spaces the tiles.
 *
 * Every link opens in a new tab: these lead off the product, and a reader who
 * followed one from the footer should not lose the page they were on.
 * `rel="noopener"` goes with it, because a tab opened this way can otherwise
 * reach back through `window.opener`.
 */
export default function SocialLinks({
  className = "lp-social",
  size = 15,
  variant = "footer",
}: {
  className?: string;
  size?: number;
  /*
   * "footer" leans on landing.css, which styles .lp-social and is imported by
   * the landing page alone. Anywhere inside the app that class resolves to
   * nothing, so "inline" carries its own styling from the theme tokens and
   * depends on no stylesheet.
   */
  variant?: "footer" | "inline";
}) {
  const inline = variant === "inline";

  return (
    <div
      className={inline ? undefined : className}
      style={inline ? { display: "flex", flexWrap: "wrap", gap: 6 } : undefined}
    >
      {BRAND_SOCIALS.map((social) => {
        const Icon = ICONS[social.key];
        return (
          <a
            key={social.key}
            href={social.href}
            target="_blank"
            rel="noopener noreferrer"
            // The icon is decorative, so the accessible name lives here or the
            // link reads as nothing at all to a screen reader.
            aria-label={`${BRAND_NAME} on ${social.label}`}
            title={social.label}
            style={
              inline
                ? {
                    width: 30,
                    height: 30,
                    borderRadius: 7,
                    border: "1px solid var(--border)",
                    background: "var(--surface-2)",
                    color: "var(--text-muted)",
                    display: "grid",
                    placeItems: "center",
                    textDecoration: "none",
                  }
                : undefined
            }
          >
            <Icon size={size} aria-hidden focusable={false} />
          </a>
        );
      })}
    </div>
  );
}
