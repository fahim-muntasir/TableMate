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
});
