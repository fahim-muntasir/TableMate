import { describe, expect, it } from 'vitest';
import {
  GUEST_COOKIE_NAME,
  GUEST_COOKIE_TTL_MS,
  createGuestCookieCodec,
} from '../../../src/http/guest-cookie.js';

const SECRET = 'unit-test-web-session-secret-0123456789abcdef';
const OTHER_SECRET = 'other-test-web-session-secret-0123456789abcdef';
const START = Date.parse('2026-12-12T00:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

function createHarness(secure = false) {
  let nowMs = START;
  const codec = createGuestCookieCodec({
    secret: SECRET,
    secure,
    now: () => nowMs,
  });

  return {
    codec,
    advance(milliseconds: number) {
      nowMs += milliseconds;
    },
    setNow(milliseconds: number) {
      nowMs = milliseconds;
    },
  };
}

function cookieHeader(value: string): string {
  return `${GUEST_COOKIE_NAME}=${value}`;
}

describe('guest cookie codec', () => {
  it('mints opaque guest identifiers', () => {
    const { codec } = createHarness();

    const first = codec.createGuestId();
    const second = codec.createGuestId();

    expect(first).toMatch(/^guest_[A-Za-z0-9_-]{16,64}$/);
    expect(second).toMatch(/^guest_[A-Za-z0-9_-]{16,64}$/);
    expect(first).not.toBe(second);
  });

  it('round-trips a signed guest identifier', () => {
    const { codec } = createHarness();
    const guestId = codec.createGuestId();

    const token = codec.issue(guestId);

    expect(token).toMatch(/^v1\.guest_/);
    expect(token).not.toContain('session_');
    expect(codec.read(cookieHeader(token))).toBe(guestId);
  });

  it('rejects a token signed with another secret', () => {
    const { codec } = createHarness();
    const other = createGuestCookieCodec({
      secret: OTHER_SECRET,
      secure: false,
      now: () => START,
    });

    const token = other.issue(codec.createGuestId());

    expect(codec.read(cookieHeader(token))).toBeNull();
  });

  it('rejects a tampered payload or signature', () => {
    const { codec } = createHarness();
    const guestId = codec.createGuestId();
    const [, , issuedAt, mac] = codec.issue(guestId).split('.');

    expect(
      codec.read(cookieHeader(`v1.guest_forgedidentifier0000000000.${issuedAt}.${mac}`)),
    ).toBeNull();
    expect(
      codec.read(
        cookieHeader(
          `v1.${guestId}.${String(Number(issuedAt) + 1)}.${mac}`,
        ),
      ),
    ).toBeNull();
    expect(codec.read(cookieHeader(`v1.${guestId}.${issuedAt}.${'A'.repeat(43)}`))).toBeNull();
  });

  it('rejects malformed tokens', () => {
    const { codec } = createHarness();
    const guestId = codec.createGuestId();

    expect(codec.read(undefined)).toBeNull();
    expect(codec.read('')).toBeNull();
    expect(codec.read(cookieHeader('not-a-token'))).toBeNull();
    expect(codec.read(cookieHeader(`${codec.issue(guestId)}.extra`))).toBeNull();
    expect(codec.read(cookieHeader(`v2.${guestId}.${Date.now()}.abc`))).toBeNull();
    expect(codec.read('other=value; theme=dark')).toBeNull();
  });

  it('rejects duplicate identity cookies', () => {
    const { codec } = createHarness();
    const guestId = codec.createGuestId();
    const token = codec.issue(guestId);

    expect(
      codec.read(`${cookieHeader(token)}; ${cookieHeader(token)}`),
    ).toBeNull();
  });

  it('accepts the identity cookie next to unrelated cookies', () => {
    const { codec } = createHarness();
    const guestId = codec.createGuestId();
    const token = codec.issue(guestId);

    expect(codec.read(`theme=dark; ${cookieHeader(token)}; locale=en`)).toBe(
      guestId,
    );
  });

  it('rejects an expired token', () => {
    const harness = createHarness();
    const guestId = harness.codec.createGuestId();
    const token = harness.codec.issue(guestId);

    harness.advance(GUEST_COOKIE_TTL_MS + 1);

    expect(harness.codec.read(cookieHeader(token))).toBeNull();
  });

  it('rejects a token issued too far in the future but tolerates small skew', () => {
    const harness = createHarness();
    const guestId = harness.codec.createGuestId();
    const token = harness.codec.issue(guestId);

    harness.advance(-2 * HOUR_MS);
    expect(harness.codec.read(cookieHeader(token))).toBeNull();

    harness.advance(2 * HOUR_MS - 30_000);
    expect(harness.codec.read(cookieHeader(token))).toBe(guestId);
  });

  it('serializes a safe Set-Cookie value', () => {
    const guestId = createHarness().codec.createGuestId();
    const insecure = createHarness(false).codec.serialize(guestId);
    const secure = createHarness(true).codec.serialize(guestId);

    expect(insecure).toContain(`${GUEST_COOKIE_NAME}=v1.`);
    expect(insecure).toContain('Path=/');
    expect(insecure).toContain('HttpOnly');
    expect(insecure).toContain('SameSite=Lax');
    expect(insecure).toContain(`Max-Age=${GUEST_COOKIE_TTL_MS / 1000}`);
    expect(insecure).not.toContain('Secure');
    expect(insecure).not.toContain('Domain=');

    expect(secure.split('; ').at(-1)).toBe('Secure');
  });

  it('refuses to sign an invalid guest identifier', () => {
    const { codec } = createHarness();

    expect(() => codec.issue('session_00000000-0000-4000-8000-000000000001')).toThrow(
      'Refusing to sign an invalid guest identifier.',
    );
    expect(() => codec.serialize('customer_1')).toThrow();
  });
});
