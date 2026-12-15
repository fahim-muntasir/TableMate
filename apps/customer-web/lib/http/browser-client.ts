import {
  apiErrorEnvelopeSchema,
  type ApiEnvelope,
} from '@tablemate/contracts';
import { SESSION_EXPIRED_MESSAGE, WebApiError } from '../web-api-error';

/**
 * Cart and order reads are cheap, but a mutation may wait on the API process.
 * The chat adapter keeps its own longer timeout because a turn can call tools.
 */
const DEFAULT_TIMEOUT_MS = 15_000;

interface SafeParser<T> {
  safeParse(input: unknown):
    | { readonly success: true; readonly data: T }
    | { readonly success: false };
}

export interface BrowserClientOptions {
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export interface BrowserMutation {
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
}

export interface BrowserClient {
  get<T>(
    path: string,
    parser: SafeParser<ApiEnvelope<T>>,
    fallbackMessage: string,
  ): Promise<T>;
  mutate<T>(
    path: string,
    mutation: BrowserMutation,
    parser: SafeParser<ApiEnvelope<T>>,
    fallbackMessage: string,
  ): Promise<T>;
}

function timeoutSignal(timeoutMs: number): AbortSignal | undefined {
  if (
    typeof AbortSignal === 'undefined' ||
    typeof AbortSignal.timeout !== 'function'
  ) {
    return undefined;
  }

  return AbortSignal.timeout(timeoutMs);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function buildInit(
  mutation: BrowserMutation,
  timeoutMs: number,
): RequestInit {
  const headers: Record<string, string> = { accept: 'application/json' };
  const init: RequestInit = {
    method: mutation.method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  };

  if (mutation.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(mutation.body);
  }

  const signal = timeoutSignal(timeoutMs);
  if (signal !== undefined) {
    init.signal = signal;
  }

  return init;
}

/**
 * Same-origin JSON transport for the browser cart and order surfaces. It never
 * reads a session identifier from the client: the signed HttpOnly cookie is the
 * only identity, and every response is validated with the shared contracts.
 */
export function createBrowserClient(
  options: BrowserClientOptions = {},
): BrowserClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<T>(
    path: string,
    mutation: BrowserMutation,
    parser: SafeParser<ApiEnvelope<T>>,
    fallbackMessage: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(path, buildInit(mutation, timeoutMs));
    } catch {
      throw new WebApiError(fallbackMessage, true);
    }

    const payload = await readJson(response);

    // A mid-session 401 means the cookie expired or was lost. Every surface
    // uses the same fixed recovery hint instead of the raw backend message.
    if (response.status === 401) {
      throw new WebApiError(SESSION_EXPIRED_MESSAGE, false, 401);
    }

    if (!response.ok) {
      const errorEnvelope = apiErrorEnvelopeSchema.safeParse(payload);
      if (errorEnvelope.success) {
        throw new WebApiError(
          errorEnvelope.data.error.message,
          errorEnvelope.data.error.retryable,
          response.status,
        );
      }

      throw new WebApiError(
        fallbackMessage,
        response.status >= 500 || response.status === 429,
        response.status,
      );
    }

    const parsed = parser.safeParse(payload);
    if (!parsed.success) {
      throw new WebApiError(fallbackMessage, true, response.status);
    }

    if (!parsed.data.ok) {
      throw new WebApiError(
        parsed.data.error.message,
        parsed.data.error.retryable,
        response.status,
      );
    }

    return parsed.data.data;
  }

  return {
    get(path, parser, fallbackMessage) {
      return request(path, { method: 'GET' }, parser, fallbackMessage);
    },

    mutate(path, mutation, parser, fallbackMessage) {
      return request(path, mutation, parser, fallbackMessage);
    },
  };
}
