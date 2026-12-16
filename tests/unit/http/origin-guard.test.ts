import { describe, expect, it } from 'vitest';
import {
  checkRequestOrigin,
  isStateChangingMethod,
  parseSerializedOrigin,
  readSingleHeader,
} from '../../../src/http/origin-guard.js';

const TRUSTED = 'http://localhost:3000';

describe('parseSerializedOrigin', () => {
  it('accepts a serialized http or https origin', () => {
    expect(parseSerializedOrigin('http://localhost:3000')).toBe(
      'http://localhost:3000',
    );
    expect(parseSerializedOrigin('https://tablemate.example')).toBe(
      'https://tablemate.example',
    );
    expect(parseSerializedOrigin('https://tablemate.example:8443')).toBe(
      'https://tablemate.example:8443',
    );
  });

  it('normalizes scheme and host case and a default port', () => {
    expect(parseSerializedOrigin('HTTP://LocalHost:3000')).toBe(
      'http://localhost:3000',
    );
    expect(parseSerializedOrigin('https://tablemate.example:443')).toBe(
      'https://tablemate.example',
    );
  });

  it('accepts a trailing slash as the empty path', () => {
    expect(parseSerializedOrigin('http://localhost:3000/')).toBe(
      'http://localhost:3000',
    );
  });

  it.each([
    ['', 'empty'],
    ['null', 'the serialized null origin'],
    ['tablemate.example', 'a relative value'],
    ['//tablemate.example', 'a scheme-relative value'],
    ['ftp://tablemate.example', 'a non-http scheme'],
    ['javascript:alert(1)', 'a script URL'],
    ['data:text/html,origin', 'a data URL'],
    ['http://user:secret@tablemate.example', 'credentials'],
    ['http://tablemate.example/app', 'a path'],
    ['http://tablemate.example/?q=1', 'a query string'],
    ['http://tablemate.example#top', 'a fragment'],
    [' http://tablemate.example', 'leading whitespace'],
    ['http://tablemate.example ', 'trailing whitespace'],
    ['http://a.example, http://b.example', 'a duplicated header value'],
  ])('rejects %s (%s)', (value) => {
    expect(parseSerializedOrigin(value)).toBeNull();
  });

  it('rejects an origin longer than the header bound', () => {
    expect(parseSerializedOrigin(`http://${'a'.repeat(2_100)}.example`)).toBeNull();
  });
});

describe('readSingleHeader', () => {
  it('returns a single header and joins duplicated values', () => {
    expect(readSingleHeader('http://localhost:3000')).toBe('http://localhost:3000');
    expect(readSingleHeader(['http://a.example', 'http://b.example'])).toBe(
      'http://a.example, http://b.example',
    );
    expect(readSingleHeader(undefined)).toBeUndefined();
    expect(readSingleHeader([])).toBeUndefined();
  });
});

describe('isStateChangingMethod', () => {
  it('treats writes as state changing and reads as safe', () => {
    expect(isStateChangingMethod('POST')).toBe(true);
    expect(isStateChangingMethod('post')).toBe(true);
    expect(isStateChangingMethod('PATCH')).toBe(true);
    expect(isStateChangingMethod('PUT')).toBe(true);
    expect(isStateChangingMethod('DELETE')).toBe(true);
    expect(isStateChangingMethod('GET')).toBe(false);
    expect(isStateChangingMethod('HEAD')).toBe(false);
    expect(isStateChangingMethod('OPTIONS')).toBe(false);
  });
});

describe('checkRequestOrigin', () => {
  it('never blocks a safe method, even with a foreign origin', () => {
    expect(
      checkRequestOrigin({
        method: 'GET',
        origin: 'http://evil.example',
        secFetchSite: 'cross-site',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
  });

  it('allows a state-changing request from the trusted origin', () => {
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: TRUSTED,
        secFetchSite: undefined,
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
  });

  it('rejects a state-changing request from another origin', () => {
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: 'http://evil.example',
        secFetchSite: 'same-origin',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
  });

  it('compares the normalized serialized origin exactly', () => {
    expect(
      checkRequestOrigin({
        method: 'PATCH',
        origin: 'HTTP://LOCALHOST:3000',
        secFetchSite: undefined,
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
    expect(
      checkRequestOrigin({
        method: 'PATCH',
        origin: 'http://localhost:3001',
        secFetchSite: undefined,
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
    expect(
      checkRequestOrigin({
        method: 'PATCH',
        origin: 'https://localhost:3000',
        secFetchSite: undefined,
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
  });

  it.each(['null', '', 'not-an-origin', 'http://evil.example/path'])(
    'rejects a malformed origin %s',
    (origin) => {
      expect(
        checkRequestOrigin({
          method: 'DELETE',
          origin,
          secFetchSite: undefined,
          trustedOrigin: TRUSTED,
        }),
      ).toEqual({ allowed: false, reason: 'malformed_origin' });
    },
  );

  it('uses fetch metadata when Origin is absent', () => {
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: 'same-origin',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: 'none',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: 'cross-site',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'fetch_site_cross_site' });
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: 'same-site',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'fetch_site_same_site' });
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: 'navigate',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'fetch_site_unrecognized' });
  });

  it('normalizes fetch metadata whitespace and case', () => {
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: ' Same-Origin ',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
  });

  it('lets Origin win when both headers are present', () => {
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: TRUSTED,
        secFetchSite: 'cross-site',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: 'http://evil.example',
        secFetchSite: 'same-origin',
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: false, reason: 'origin_mismatch' });
  });

  it('allows a non-browser request that sends no fetch metadata', () => {
    // A client without ambient cookies is not a CSRF vector, and the guest
    // identity always comes from a cookie.
    expect(
      checkRequestOrigin({
        method: 'POST',
        origin: undefined,
        secFetchSite: undefined,
        trustedOrigin: TRUSTED,
      }),
    ).toEqual({ allowed: true });
  });
});
