/**
 * Acquisition attribution: where a reader actually came from, kept apart from
 * whichever login method they happen to use. First touch wins — the channel
 * that brought someone in the first time is the one worth counting — and later
 * visits only add last touch when nothing is stored yet.
 *
 * Captured by the proxy (see proxy.ts), stored in a first-party cookie, and
 * attached to every signup so the subscriber row knows its own channel.
 */

export type Attribution = { source: string; medium: string | null; campaign: string | null };

/** Only the channel names we act on; anything else stays generic. */
const KNOWN_SOURCES = new Set(["threads", "instagram", "tiktok", "facebook", "whatsapp", "google", "x", "direct"]);

export const ATTRIBUTION_COOKIE = "ph_attr";
const ATTRIBUTION_TTL_S = 180 * 24 * 60 * 60; // 180 days

const clean = (value: string | null | undefined, max: number): string | null => {
  if (!value) return null;
  const v = value.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, max);
  return v.length >= 1 ? v : null; // keep one-character channels like `x`
};

const normalise = (source: string | null, medium: string | null, campaign: string | null): Attribution | null => {
  if (!source) return null;
  return { source, medium, campaign };
};

/** Read the stored first-touch attribution from a `Cookie` header. */
export function readAttribution(cookieHeader: string | null | undefined): Attribution | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== ATTRIBUTION_COOKIE) continue;
    try {
      const parsed = JSON.parse(decodeURIComponent(part.slice(eq + 1).trim())) as Partial<Attribution>;
      return normalise(clean(parsed.source, 40), clean(parsed.medium, 40), clean(parsed.campaign, 60));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Work out what to store for this request, from the URL and the referrer.
 * Returns null when nothing worth counting arrived, so an existing cookie
 * (first touch) is left untouched.
 */
export function attributionFrom(url: URL, referrer: string | null | undefined): Attribution | null {
  const utmSource = clean(url.searchParams.get("utm_source"), 40);
  const ref = referrer ? safeOrigin(referrer) : null;

  let source = utmSource;
  let medium = clean(url.searchParams.get("utm_medium"), 40);
  let campaign = clean(url.searchParams.get("utm_campaign"), 60);

  if (!source && ref) {
    // Same-site navigation carries our own host as referrer — that is not acquisition.
    if (ref === safeOrigin(url.toString())) return null;
    source = channelFromHost(ref);
    medium = medium ?? "referral";
  }
  if (!source) return null; // Direct hit with no parameters: keep whatever is stored.
  return normalise(source, medium, campaign);
}

/** Map a referring host onto a channel name, or fall back to generic referral. */
function channelFromHost(host: string): string {
  if (KNOWN_SOURCES.has(host)) return host;
  const brand = KNOWN_SOURCES.has(host.split(".")[0] ?? "") ? (host.split(".")[0] as string) : null;
  if (brand) return brand;
  if (host === "wa.me" || host.endsWith("whatsapp.com")) return "whatsapp";
  if (host.endsWith("twitter.com")) return "x";
  return "referral";
}

function safeOrigin(value: string): string | null {
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase() || null;
  } catch {
    return null;
  }
}

/** The `Set-Cookie` value that stores a first touch, or null when nothing was found. */
export function attributionCookie(attr: Attribution | null): string | null {
  if (!attr) return null;
  const value = encodeURIComponent(JSON.stringify(attr));
  return `${ATTRIBUTION_COOKIE}=${value}; Path=/; Max-Age=${ATTRIBUTION_TTL_S}; SameSite=Lax; HttpOnly`;
}