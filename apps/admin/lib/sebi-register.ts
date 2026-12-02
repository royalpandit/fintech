import "server-only";
import { withFeedCache } from "@/lib/market-rate-limit";

/**
 * SEBI's public register, looked up one registration at a time.
 *
 * SEBI publishes no API. What it does have is the AJAX endpoint behind the
 * "Intermediaries" search on sebi.gov.in, which takes a registration number and
 * answers with that one row — so a registration can be checked on demand
 * instead of mirroring 6,000 of them. Two things had to be found by reading the
 * page's own script: the endpoint is /sebiweb/ajax/other/getintmfpiinfo.jsp,
 * and `doDirect` must be "0" — left empty, every search returns "No record(s)
 * available", which is indistinguishable from a number that is genuinely not
 * registered and would have failed every applicant.
 *
 * The category id is part of the query, so each prefix is checked against its
 * own register: an INA number searched under Research Analysts is correctly not
 * found. The ids are not documented anywhere; they were established by querying
 * each one and reading back the prefixes it returns.
 *
 * This is a scrape of a government web page, not a contract. It will break the
 * day SEBI changes that page, and every failure path here is therefore
 * "unavailable" rather than "not registered" — see SebiLookup.
 */

export type SebiRegistrationType =
  | "investment_advisor"
  | "research_analyst"
  | "portfolio_manager"
  | "stock_broker";

const SEBI_CATEGORY: Record<
  SebiRegistrationType,
  { intmId: number; prefix: string; label: string }
> = {
  investment_advisor: { intmId: 13, prefix: "INA", label: "Investment Adviser" },
  research_analyst: { intmId: 14, prefix: "INH", label: "Research Analyst" },
  portfolio_manager: { intmId: 33, prefix: "INP", label: "Portfolio Manager" },
  stock_broker: { intmId: 2, prefix: "INZ", label: "Stock Broker" },
};

export function isSebiRegistrationType(value: unknown): value is SebiRegistrationType {
  return typeof value === "string" && value in SEBI_CATEGORY;
}

export function sebiCategoryLabel(type: SebiRegistrationType): string {
  return SEBI_CATEGORY[type].label;
}

/**
 * The three answers, and the difference between the last two is the whole
 * point: "not_found" is evidence about the applicant, "unavailable" is evidence
 * about us. Only the first may be held against someone.
 */
export type SebiLookup =
  | { status: "matched"; registeredName: string; registrationNo: string }
  | { status: "not_found" }
  | { status: "unavailable" };

const ENDPOINT = "https://www.sebi.gov.in/sebiweb/ajax/other/getintmfpiinfo.jsp";
const REFERER = "https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=13";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** The handful of entities SEBI's page emits; names carry "&" and initials. */
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, "")).trim();

/** The title/value pairs of the single record SEBI returns. */
function readFields(html: string): Map<string, string> {
  const out = new Map<string, string>();
  // [\s\S] rather than the dotAll flag: this file compiles against a target
  // older than es2018, where /s is a syntax error.
  const re =
    /<div class='title'><span>([\s\S]*?)<\/span><\/div><div class='value[^']*'><span>([\s\S]*?)<\/span>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const key = stripTags(m[1]!);
    const value = stripTags(m[2]!);
    if (key && !out.has(key)) out.set(key, value);
  }
  return out;
}

async function fetchRegistration(intmId: number, regNo: string): Promise<SebiLookup> {
  const body = new URLSearchParams({
    nextValue: "1",
    next: "n",
    intmId: String(intmId),
    contPer: "",
    name: "",
    regNo,
    email: "",
    location: "",
    exchange: "",
    affiliate: "",
    alp: "",
    language: "2",
    model: "",
    esgCategory: "",
    // "0" is what the page's own pagination sends. Empty returns nothing.
    doDirect: "0",
    intmIds: "",
  });

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": UA,
        Referer: REFERER,
        "X-Requested-With": "XMLHttpRequest",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!res.ok) return { status: "unavailable" };

    const html = await res.text();
    if (/No record\(s\) available/i.test(html)) return { status: "not_found" };

    const fields = readFields(html);
    const registeredName = fields.get("Name") ?? "";
    const registrationNo = fields.get("Registration No.") ?? "";

    // A reply that is neither a refusal nor a readable record means the page
    // has changed shape. That is our problem, not the applicant's.
    if (!registeredName || !registrationNo) return { status: "unavailable" };
    if (registrationNo.toUpperCase() !== regNo.toUpperCase()) return { status: "not_found" };

    return { status: "matched", registeredName, registrationNo: registrationNo.toUpperCase() };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * Look up one registration, caching the answer for a day.
 *
 * The register changes on SEBI's own schedule, not ours, and the same number
 * arrives again whenever someone resubmits a form — so a day is both fresh
 * enough to be true and polite to a government website.
 *
 * Only an answer is cached. An "unavailable" is thrown past the cache instead
 * of stored, because a minute of SEBI being unreachable must not leave every
 * applicant for the next 24 hours unverifiable.
 */
export async function lookupSebiRegistration(
  type: SebiRegistrationType,
  registrationNo: string,
): Promise<SebiLookup> {
  const regNo = registrationNo.trim().toUpperCase();
  const category = SEBI_CATEGORY[type];
  if (!regNo || !new RegExp(`^${category.prefix}[0-9]{9}$`).test(regNo)) {
    // The format check upstream already rejects this; reaching here means the
    // number cannot be in that register anyway.
    return { status: "not_found" };
  }

  try {
    return await withFeedCache(
      `sebi-register:${category.intmId}:${regNo}`,
      24 * 60 * 60_000,
      25 * 60 * 60_000,
      async () => {
        const result = await fetchRegistration(category.intmId, regNo);
        // The cache stores what resolves and keeps nothing that throws, which is
        // how "unavailable" stays out of it.
        if (result.status === "unavailable") throw new Error("SEBI register unavailable");
        return result;
      },
    );
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * Do two names describe the same entity?
 *
 * Deliberately loose, and deliberately advisory. A registrant writes "1FC
 * Securities Private Limited" on SEBI's register and "1FC Securities" on a
 * sign-up form; an individual adviser registers under a firm name entirely.
 * Neither is fraud, so this never rejects — it tells the reviewer whether the
 * two agree, and a "no" is a thing to look at rather than a verdict.
 */
export function namesAgree(a: string, b: string): boolean {
  const normalise = (s: string) =>
    s
      .toUpperCase()
      .replace(/&/g, " AND ")
      .replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|INDIA|COMPANY|CO|THE|M\/S)\b/g, " ")
      .replace(/[^A-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const left = normalise(a);
  const right = normalise(b);
  if (!left.length || !right.length) return false;

  const smaller = left.length <= right.length ? left : right;
  const larger = new Set(left.length <= right.length ? right : left);
  const shared = smaller.filter((token) => larger.has(token)).length;
  // Most of the shorter name's words appearing in the longer one is agreement;
  // one word in common is a coincidence.
  return shared >= Math.max(1, Math.ceil(smaller.length * 0.6));
}
