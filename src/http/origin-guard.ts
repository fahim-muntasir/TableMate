/**
 * Origin and Fetch Metadata validation for state-changing customer API calls.
 *
 * The rule is deliberately narrow: a browser request that changes state must
 * prove it came from the customer web origin. A browser always sends `Origin`
 * for a cross-origin write, and modern browsers also send `Sec-Fetch-Site`, so
 * an attacker's page cannot suppress both. A request with neither header can
 * only come from a non-browser client, which carries no ambient cookie and is
 * therefore not a CSRF vector.
 */

const STATE_CHANGING_METHODS: ReadonlySet<string> = new Set([
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

/** Bounds hostile header values before any parsing work happens. */
const MAX_ORIGIN_LENGTH = 2_048;

const SAFE_FETCH_SITES: ReadonlySet<string> = new Set(['same-origin', 'none']);

export type OriginRejectionReason =
  | 'malformed_origin'
  | 'origin_mismatch'
  | 'fetch_site_cross_site'
  | 'fetch_site_same_site'
  | 'fetch_site_unrecognized';

export type OriginDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: OriginRejectionReason };

export interface OriginCheckInput {
  readonly method: string;
  readonly origin: string | undefined;
  readonly secFetchSite: string | undefined;
  readonly trustedOrigin: string;
}

export function isStateChangingMethod(method: string): boolean {
  return STATE_CHANGING_METHODS.has(method.toUpperCase());
}

/** Node joins duplicated headers with ", ", which must not parse as an origin. */
export function readSingleHeader(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? undefined : value.join(', ');
  }
  return undefined;
}

/**
 * Parses a strictly serialized origin such as `https://example.com:8443`.
 *
 * Each component is checked explicitly rather than trusting `URL.origin`, so a
 * value carrying credentials, a path, a query, a fragment, or surrounding
 * whitespace is rejected instead of being normalized into something valid.
 * Returns the normalized origin, or `null` when the value is not one.
 */
export function parseSerializedOrigin(value: string): string | null {
  if (value.length === 0 || value.length > MAX_ORIGIN_LENGTH) {
    return null;
  }
  if (value.trim() !== value) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.username !== '' || url.password !== '') {
    return null;
  }
  // `new URL('http://host')` normalizes the empty path to '/', which is the
  // only path an origin may carry.
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return null;
  }
  // `Origin: null` deserializes here, because 'null' is not a valid URL.

  return url.origin;
}

/**
 * Decides whether a request may proceed. `Origin` wins when present: a
 * mismatched value is rejected even if `Sec-Fetch-Site` looks acceptable, so a
 * proxy or client that rewrites only one header cannot downgrade the check.
 */
export function checkRequestOrigin(input: OriginCheckInput): OriginDecision {
  if (!isStateChangingMethod(input.method)) {
    return { allowed: true };
  }

  if (input.origin !== undefined) {
    const parsed = parseSerializedOrigin(input.origin);
    if (parsed === null) {
      return { allowed: false, reason: 'malformed_origin' };
    }
    if (parsed !== input.trustedOrigin) {
      return { allowed: false, reason: 'origin_mismatch' };
    }
    return { allowed: true };
  }

  if (input.secFetchSite !== undefined) {
    const site = input.secFetchSite.trim().toLowerCase();
    if (SAFE_FETCH_SITES.has(site)) {
      return { allowed: true };
    }
    if (site === 'cross-site') {
      return { allowed: false, reason: 'fetch_site_cross_site' };
    }
    if (site === 'same-site') {
      return { allowed: false, reason: 'fetch_site_same_site' };
    }
    return { allowed: false, reason: 'fetch_site_unrecognized' };
  }

  return { allowed: true };
}
