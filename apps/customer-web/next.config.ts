import type { NextConfig } from 'next';
import { resolveApiBaseUrl } from './lib/api/base-url';

/**
 * The browser talks to the same origin, and Next proxies `/api/*` to the
 * backend. That keeps `API_BASE_URL` server-side only: no CORS and no backend
 * hostname in the client bundle.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Avoid advertising the framework and its version to every visitor.
  poweredByHeader: false,
  /**
   * Baseline browser protections. A strict Content-Security-Policy is
   * deliberately excluded: it needs nonce wiring and is a separate change.
   */
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
  async rewrites() {
    const apiBaseUrl = resolveApiBaseUrl(process.env);

    return [
      {
        source: '/api/:path*',
        destination: `${apiBaseUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
