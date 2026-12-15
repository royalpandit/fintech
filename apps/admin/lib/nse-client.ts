import "server-only";

/**
 * NSE website client.
 *
 * Their JSON endpoints 401/403 unless the request carries cookies from a prior
 * GET of the site. We handshake once, reuse the jar for a few minutes, and redo
 * it if a call comes back forbidden.
 *
 * The handshake used to be a single GET of the homepage that threw when that
 * one response carried no Set-Cookie. It stopped working: NSE now 301s from
 * nseindia.com to nseindia.in, so the cookies arrive on a later hop than the one
 * being read, and FII/DII, bulk deals and the IPO calendar all failed with
 * "NSE handshake returned no cookies" while the option chain — which warms two
 * pages and collects across both — kept working. This now warms the same way.
 */

const BASE = (process.env.NSE_BASE_URL || "https://www.nseindia.com").replace(/\/$/, "");
const UA =
  process.env.NSE_USER_AGENT ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

type Jar = { header: string; until: number };
let jar: Jar | null = null;
let handshakeInflight: Promise<string> | null = null;

const JAR_TTL_MS = 6 * 60_000;

/** Headers for the JSON calls. `identity` because Akamai otherwise brotli-encodes
 *  and undici hands back raw bytes; the Sec-Fetch trio is what a real XHR sends. */
function browserHeaders(cookie?: string): Record<string, string> {
  return {
    "User-Agent": UA,
    Accept: "*/*",
    "Accept-Encoding": "identity",
    "Accept-Language": "en-GB,en-US;q=0.9,en;q=0.8",
    Referer: `${BASE}/`,
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

/** Headers for the page loads that warm the jar — a browser navigating, not an XHR. */
const NAV_HEADERS: Record<string, string> = {
  "User-Agent": UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-GB,en-US;q=0.9,en;q=0.8",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Upgrade-Insecure-Requests": "1",
};

/** Adds this response's Set-Cookie pairs to `jarMap`, newest value winning. */
function collectCookies(res: Response, jarMap: Map<string, string>): void {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  // Called on the receiver — a detached getSetCookie throws Illegal invocation.
  const list = typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
  const raw = list.length ? list : [res.headers.get("set-cookie") ?? ""].filter(Boolean);
  for (const c of raw) {
    const pair = c.split(";")[0] ?? "";
    const idx = pair.indexOf("=");
    if (idx > 0) jarMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

async function handshake(): Promise<string> {
  if (jar && Date.now() < jar.until && jar.header) return jar.header;
  if (handshakeInflight) return handshakeInflight;

  handshakeInflight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const jarMap = new Map<string, string>();

      /* Two hops, cookies collected from both.
       *
       * Akamai hands out its bot cookie across the redirect and the second page
       * load, not necessarily on the first response, so reading one response
       * and giving up is what broke. A hop that yields nothing is not an error
       * here — only an empty jar at the end is. */
      const hop = async (url: string, referer?: string) => {
        const res = await fetch(url, {
          headers: {
            ...NAV_HEADERS,
            ...(referer ? { Referer: referer, "Sec-Fetch-Site": "same-origin" } : {}),
            ...(jarMap.size
              ? { Cookie: [...jarMap].map(([k, v]) => `${k}=${v}`).join("; ") }
              : {}),
          },
          redirect: "follow",
          cache: "no-store",
          signal: controller.signal,
        });
        collectCookies(res, jarMap);
      };

      await hop(`${BASE}/`);
      // A report page, because the cookie Akamai issues on a bare homepage is
      // not always enough for the JSON endpoints behind it.
      await hop(`${BASE}/reports/fii-dii`, `${BASE}/`).catch(() => {});

      const header = [...jarMap].map(([k, v]) => `${k}=${v}`).join("; ");
      if (!header) throw new Error("NSE handshake returned no cookies");
      jar = { header, until: Date.now() + JAR_TTL_MS };
      return header;
    } finally {
      clearTimeout(timer);
      handshakeInflight = null;
    }
  })();

  return handshakeInflight;
}

export function nsePath(envName: string, fallback: string): string {
  const raw = process.env[envName]?.trim() || fallback;
  return raw.startsWith("http") ? raw : `${BASE}${raw.startsWith("/") ? raw : `/${raw}`}`;
}

export async function nseGetJson<T>(
  pathOrUrl: string,
  query?: Record<string, string>,
): Promise<T> {
  const url = new URL(pathOrUrl.startsWith("http") ? pathOrUrl : `${BASE}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  }

  const attempt = async (cookie: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url.toString(), {
        headers: browserHeaders(cookie),
        cache: "no-store",
        signal: controller.signal,
      });
      return res;
    } finally {
      clearTimeout(timer);
    }
  };

  let cookie = await handshake();
  let res = await attempt(cookie);
  if (res.status === 401 || res.status === 403) {
    jar = null;
    cookie = await handshake();
    res = await attempt(cookie);
  }
  if (!res.ok) throw new Error(`NSE HTTP ${res.status} on ${url.pathname}`);
  return (await res.json()) as T;
}
