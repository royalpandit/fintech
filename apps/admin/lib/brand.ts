export const BRAND_NAME = "Finuer";
export const BRAND_TAGLINE = "Learn. Invest. Connect. Succeed.";
/** Dark wordmark + gradient icon — for light theme backgrounds */
export const BRAND_LOGO_SRC = "/finuer-logo.png";
/** White wordmark + gradient icon — for dark / black theme backgrounds */
export const BRAND_LOGO_DARK_SRC = "/finuer-logo-dark.png";
export const BRAND_SUPPORT_EMAIL = "support@finuer.ai";

/**
 * Finuer's own profiles, in the order they are shown.
 *
 * One list rather than markup: the footer carried four of these as href="#",
 * which is a link that looks live and goes nowhere. Anything that needs to
 * point at a Finuer account — footer, share sheet, email, structured data —
 * reads them from here, so a new network or a changed handle is one edit.
 *
 * `key` is what picks the icon in components/brand/social-links.tsx; adding a
 * network means adding it there too, and TypeScript will say so.
 */
export type BrandSocialKey =
  | "x" | "instagram" | "youtube" | "linkedin" | "facebook" | "reddit" | "telegram";

export type BrandSocial = { key: BrandSocialKey; label: string; href: string };

export const BRAND_SOCIALS: readonly BrandSocial[] = [
  { key: "x",         label: "X",         href: "https://x.com/finuerapp" },
  { key: "instagram", label: "Instagram", href: "https://www.instagram.com/finuerapp/" },
  { key: "youtube",   label: "YouTube",   href: "https://www.youtube.com/@Finuer" },
  { key: "linkedin",  label: "LinkedIn",  href: "https://www.linkedin.com/company/finuer/" },
  { key: "facebook",  label: "Facebook",  href: "https://www.facebook.com/profile.php?id=61593656523022" },
  { key: "reddit",    label: "Reddit",    href: "https://www.reddit.com/user/Finuer/" },
  { key: "telegram",  label: "Telegram",  href: "https://t.me/finuer" },
] as const;

/** Finuer brand palette — use in JS/charts; CSS mirrors these as --brand-* tokens */
export const BRAND_COLORS = {
  primary: "#0EA5E9",
  primaryDark: "#0284C7",
  accent: "#06B6D4",
  navy: "#0F172A",
  success: "#22C55E",
  danger: "#EF4444",
  warning: "#F59E0B",
  light: {
    bg: "#F8FAFC",
    surface: "#FFFFFF",
    sidebar: "#FFFFFF",
    border: "#E2E8F0",
    text: "#0F172A",
    textMuted: "#64748B",
    hover: "#F1F5F9",
    chartBg: "#FFFFFF",
    chartGrid: "#E2E8F0",
  },
  dark: {
    bg: "#020617",
    surface: "#0F172A",
    sidebar: "#111827",
    border: "#1E293B",
    text: "#F8FAFC",
    textMuted: "#94A3B8",
    hover: "#1E293B",
    chartBg: "#0F172A",
    chartGrid: "#1E293B",
  },
} as const;
