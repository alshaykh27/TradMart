/**
 * Order source attribution (internal only — never shown to the customer).
 *
 * Ad links carry distinct UTM values per creative (e.g. utm_content=
 * gift_v5_499_a / self_v6_499 / ugc_v7_499) plus Meta's fbclid. Before this,
 * none of it reached the orders table, so an order could not be tied back to
 * the ad/placement that produced it.
 *
 * Capture is first-touch per browser session: the landing page stores the
 * params in sessionStorage, and checkout (landing form or cart) sends them
 * with the order. Everything is bounded/sanitised server-side too, and a
 * missing or malformed attribution NEVER blocks an order.
 */

export type OrderAttribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  landingPath?: string;
  referrer?: string;
};

const MAX_VALUE = 200;
const MAX_FBCLID = 512;
const STORAGE_KEY = "tm_attribution_v1";

function clean(value: unknown, max = MAX_VALUE): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Referrer reduced to origin+path: no query string can carry personal data. */
export function sanitizeReferrer(value: unknown): string | undefined {
  const raw = clean(value, 512);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return `${url.origin}${url.pathname}`.slice(0, MAX_VALUE);
  } catch {
    return undefined;
  }
}

function sanitizeLandingPath(value: unknown): string | undefined {
  const raw = clean(value);
  if (!raw || !raw.startsWith("/")) return undefined;
  return raw.split("?")[0].slice(0, MAX_VALUE);
}

/** Normalises untrusted input (browser payload or stored JSON) or returns null. */
export function sanitizeAttribution(input: unknown): OrderAttribution | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const attribution: OrderAttribution = {
    utmSource: clean(raw.utmSource),
    utmMedium: clean(raw.utmMedium),
    utmCampaign: clean(raw.utmCampaign),
    utmContent: clean(raw.utmContent),
    utmTerm: clean(raw.utmTerm),
    fbclid: clean(raw.fbclid, MAX_FBCLID),
    landingPath: sanitizeLandingPath(raw.landingPath),
    referrer: sanitizeReferrer(raw.referrer),
  };
  for (const key of Object.keys(attribution) as (keyof OrderAttribution)[]) {
    if (attribution[key] === undefined) delete attribution[key];
  }
  return Object.keys(attribution).length > 0 ? attribution : null;
}

/** Parses attribution from a landing URL's query string. */
export function attributionFromSearchParams(
  params: URLSearchParams,
  landingPath?: string,
  referrer?: string,
): OrderAttribution | null {
  return sanitizeAttribution({
    utmSource: params.get("utm_source") ?? undefined,
    utmMedium: params.get("utm_medium") ?? undefined,
    utmCampaign: params.get("utm_campaign") ?? undefined,
    utmContent: params.get("utm_content") ?? undefined,
    utmTerm: params.get("utm_term") ?? undefined,
    fbclid: params.get("fbclid") ?? undefined,
    landingPath,
    referrer,
  });
}

/**
 * Short human label for admin/Telegram: the creative id when present
 * (utm_content), else campaign, else source/medium. Null when unknown.
 */
export function attributionLabel(input: unknown): string | null {
  const attribution = sanitizeAttribution(input);
  if (!attribution) return null;
  if (attribution.utmContent) return attribution.utmContent;
  if (attribution.utmCampaign) return attribution.utmCampaign;
  if (attribution.utmSource) {
    return attribution.utmMedium
      ? `${attribution.utmSource} / ${attribution.utmMedium}`
      : attribution.utmSource;
  }
  if (attribution.fbclid) return "Meta (fbclid)";
  return null;
}

/** Browser only: remember first-touch attribution for this session. */
export function captureAttributionFromLocation(): void {
  try {
    if (typeof window === "undefined") return;
    if (window.sessionStorage.getItem(STORAGE_KEY)) return;
    const attribution = attributionFromSearchParams(
      new URLSearchParams(window.location.search),
      window.location.pathname,
      document.referrer || undefined,
    );
    if (attribution) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attribution));
    }
  } catch {
    // Attribution is best-effort; storage failures must never affect shopping.
  }
}

/** Browser only: stored first-touch, falling back to the current URL. */
export function readStoredAttribution(): OrderAttribution | undefined {
  try {
    if (typeof window === "undefined") return undefined;
    captureAttributionFromLocation();
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (stored) {
      return sanitizeAttribution(JSON.parse(stored)) ?? undefined;
    }
    return (
      attributionFromSearchParams(
        new URLSearchParams(window.location.search),
        window.location.pathname,
        document.referrer || undefined,
      ) ?? undefined
    );
  } catch {
    return undefined;
  }
}
