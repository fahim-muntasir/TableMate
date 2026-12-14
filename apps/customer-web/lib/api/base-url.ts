/**
 * Server-only API base URL. Next proxies browser requests through `/api`, so
 * this value is never exposed to the client and has no public copy.
 */
export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:3001';

export class WebConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebConfigError';
  }
}

/**
 * Validates `API_BASE_URL` at the server boundary. The raw value is never
 * echoed in the error message because it may contain operator-only details.
 */
export function resolveApiBaseUrl(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const raw = env.API_BASE_URL?.trim();

  if (raw === undefined || raw === '') {
    return DEFAULT_API_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new WebConfigError(
      'API_BASE_URL must be an absolute URL such as http://127.0.0.1:3001.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WebConfigError('API_BASE_URL must use http or https.');
  }

  return parsed.toString().replace(/\/+$/, '');
}
