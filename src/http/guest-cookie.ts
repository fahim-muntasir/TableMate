import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { WEB_GUEST_ID_PATTERN } from '../domain/web-guest.js';

/** Cookie name for the signed browser guest identity. */
export const GUEST_COOKIE_NAME = 'tm_guest';

/** Guest cookie lifetime. The token itself carries the issue time. */
export const GUEST_COOKIE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const TOKEN_VERSION = 'v1';
const MAX_TOKEN_LENGTH = 256;
const MAX_HEADER_LENGTH = 4096;
const CLOCK_SKEW_MS = 60_000;
const ISSUED_AT_PATTERN = /^\d{1,12}$/;
const MAC_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface GuestCookieOptions {
  readonly secret: string;
  /** Adds the `Secure` attribute; true when the API runs in production. */
  readonly secure: boolean;
  readonly ttlMs?: number;
  /** Injectable clock so expiry tests stay deterministic. */
  readonly now?: () => number;
}

export interface GuestCookieCodec {
  /** Mints an opaque guest identifier that is safe to sign and to store. */
  createGuestId(): string;
  /** Signs a guest identifier into a cookie token. */
  issue(guestId: string): string;
  /** Verifies the Cookie header and returns the trusted guest identifier. */
  read(cookieHeader: string | undefined): string | null;
  /** Builds the full `Set-Cookie` value with safe attributes. */
  serialize(guestId: string): string;
}

/**
 * Signed, HttpOnly guest identity. The token carries only the opaque guest
 * identifier and its issue time; it never contains a session or customer ID.
 * Every parse failure, signature mismatch, or expired token yields `null`.
 */
export function createGuestCookieCodec({
  secret,
  secure,
  ttlMs = GUEST_COOKIE_TTL_MS,
  now = Date.now,
}: GuestCookieOptions): GuestCookieCodec {
  function sign(guestId: string, issuedAt: string): string {
    return createHmac('sha256', secret)
      .update(`${TOKEN_VERSION}.${guestId}.${issuedAt}`)
      .digest('base64url');
  }

  function issue(guestId: string): string {
    if (!WEB_GUEST_ID_PATTERN.test(guestId)) {
      throw new Error('Refusing to sign an invalid guest identifier.');
    }

    const issuedAt = String(Math.floor(now() / 1000));
    return `${TOKEN_VERSION}.${guestId}.${issuedAt}.${sign(guestId, issuedAt)}`;
  }

  function verify(token: string): string | null {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 4) {
      return null;
    }

    const [version, guestId, issuedAt, mac] = parts;
    if (
      version !== TOKEN_VERSION ||
      guestId === undefined ||
      issuedAt === undefined ||
      mac === undefined
    ) {
      return null;
    }
    if (!WEB_GUEST_ID_PATTERN.test(guestId) || !ISSUED_AT_PATTERN.test(issuedAt)) {
      return null;
    }
    if (!MAC_PATTERN.test(mac)) {
      return null;
    }

    const expected = Buffer.from(sign(guestId, issuedAt), 'base64url');
    const supplied = Buffer.from(mac, 'base64url');
    if (
      expected.length !== supplied.length ||
      !timingSafeEqual(expected, supplied)
    ) {
      return null;
    }

    const issuedAtMs = Number(issuedAt) * 1000;
    const currentMs = now();
    if (issuedAtMs > currentMs + CLOCK_SKEW_MS) {
      return null;
    }
    if (currentMs - issuedAtMs > ttlMs) {
      return null;
    }

    return guestId;
  }

  function read(cookieHeader: string | undefined): string | null {
    if (cookieHeader === undefined || cookieHeader.length === 0) {
      return null;
    }
    if (cookieHeader.length > MAX_HEADER_LENGTH) {
      return null;
    }

    let value: string | undefined;
    for (const part of cookieHeader.split(';')) {
      const separator = part.indexOf('=');
      if (separator === -1) {
        continue;
      }
      if (part.slice(0, separator).trim() !== GUEST_COOKIE_NAME) {
        continue;
      }
      // A duplicated identity cookie is ambiguous, so reject the request.
      if (value !== undefined) {
        return null;
      }
      value = part.slice(separator + 1).trim();
    }

    return value === undefined ? null : verify(value);
  }

  function serialize(guestId: string): string {
    const token = issue(guestId);
    const attributes = [
      `${GUEST_COOKIE_NAME}=${token}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(ttlMs / 1000)}`,
    ];
    if (secure) {
      attributes.push('Secure');
    }

    return attributes.join('; ');
  }

  return {
    createGuestId: () => `guest_${randomBytes(32).toString('base64url')}`,
    issue,
    read,
    serialize,
  };
}
