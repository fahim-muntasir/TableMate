import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_BASE_URL,
  WebConfigError,
  resolveApiBaseUrl,
} from '../lib/api/base-url';

describe('resolveApiBaseUrl', () => {
  it('falls back to the local backend when unset or empty', () => {
    expect(resolveApiBaseUrl({})).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl({ API_BASE_URL: '' })).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl({ API_BASE_URL: '   ' })).toBe(
      DEFAULT_API_BASE_URL,
    );
  });

  it('strips trailing slashes from a valid URL', () => {
    expect(
      resolveApiBaseUrl({ API_BASE_URL: 'http://backend.test:4000/' }),
    ).toBe('http://backend.test:4000');
    expect(
      resolveApiBaseUrl({ API_BASE_URL: ' https://backend.test/ ' }),
    ).toBe('https://backend.test');
  });

  it('rejects non-http protocols', () => {
    expect(() =>
      resolveApiBaseUrl({ API_BASE_URL: 'ftp://backend.test' }),
    ).toThrow(WebConfigError);
  });

  it('rejects values that are not absolute URLs without echoing them', () => {
    try {
      resolveApiBaseUrl({ API_BASE_URL: 'not-a-url-with-a-secret' });
      expect.unreachable('expected a configuration error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebConfigError);
      expect(String(error)).not.toContain('secret');
    }
  });
});
