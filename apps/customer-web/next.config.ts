import type { NextConfig } from 'next';
import { resolveApiBaseUrl } from './lib/api/base-url';

/**
 * The browser talks to the same origin, and Next proxies `/api/*` to the
 * backend. That keeps `API_BASE_URL` server-side only: no CORS and no backend
 * hostname in the client bundle.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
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
