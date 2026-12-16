import { afterEach, describe, expect, it } from 'vitest';
import { WebConfigError } from '../lib/api/base-url';

const ORIGINAL_API_BASE_URL = process.env.API_BASE_URL;

afterEach(() => {
  if (ORIGINAL_API_BASE_URL === undefined) {
    delete process.env.API_BASE_URL;
  } else {
    process.env.API_BASE_URL = ORIGINAL_API_BASE_URL;
  }
});

async function readRewrites() {
  const config = (await import('../next.config')).default;
  const rewrites = config.rewrites;

  if (typeof rewrites !== 'function') {
    throw new Error('next.config.ts must define a rewrites function');
  }

  return rewrites();
}

describe('next.config', () => {
  it('proxies the browser /api path to the configured backend', async () => {
    process.env.API_BASE_URL = 'http://backend.test:4000';

    await expect(readRewrites()).resolves.toEqual([
      {
        source: '/api/:path*',
        destination: 'http://backend.test:4000/api/:path*',
      },
    ]);
  });

  it('defaults to the local backend without an environment variable', async () => {
    delete process.env.API_BASE_URL;

    await expect(readRewrites()).resolves.toEqual([
      {
        source: '/api/:path*',
        destination: 'http://127.0.0.1:3001/api/:path*',
      },
    ]);
  });

  it('fails fast when the backend URL is invalid', async () => {
    process.env.API_BASE_URL = 'ftp://backend.test';

    await expect(readRewrites()).rejects.toBeInstanceOf(WebConfigError);
  });

  it('does not advertise the framework', async () => {
    const config = (await import('../next.config')).default;

    expect(config.poweredByHeader).toBe(false);
  });

  it('sets baseline browser protections without a CSP', async () => {
    const config = (await import('../next.config')).default;
    const headers = config.headers;

    if (typeof headers !== 'function') {
      throw new Error('next.config.ts must define a headers function');
    }

    const rules = await headers();
    const applied = rules.flatMap((rule) => rule.headers);

    expect(rules[0]?.source).toBe('/:path*');
    expect(applied).toEqual([
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ]);
    expect(applied.map((header) => header.key)).not.toContain(
      'Content-Security-Policy',
    );
  });
});
