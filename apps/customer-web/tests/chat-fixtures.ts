import type {
  ConversationMessage,
  PresentationBlock,
  SessionStateData,
} from '@tablemate/contracts';
import { vi } from 'vitest';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function textResponse(body: string, status: number): Response {
  return new Response(body, { status });
}

export const sessionStateFixture: SessionStateData = {
  active: true,
  startedAt: '2026-12-14T06:00:00.000Z',
  lastActivityAt: '2026-12-14T06:00:00.000Z',
};

export const userMessageFixture: ConversationMessage = {
  role: 'user',
  text: 'What do you recommend?',
};

export const assistantMessageFixture: ConversationMessage = {
  role: 'assistant',
  text: 'The chicken biryani is the house favourite.',
};

export function okSession(): Response {
  return jsonResponse({ ok: true, data: sessionStateFixture });
}

export function okHistory(
  messages: readonly ConversationMessage[] = [],
): Response {
  return jsonResponse({ ok: true, data: { messages } });
}

export function okReply(
  text: string,
  blocks?: readonly PresentationBlock[],
): Response {
  return jsonResponse({
    ok: true,
    data: {
      message: {
        role: 'assistant',
        text,
        ...(blocks === undefined ? {} : { blocks }),
      },
    },
  });
}

const emptyCart = {
  lines: [],
  itemCount: 0,
  subtotalCents: 0,
  totalCents: 0,
  currency: 'BDT',
};

export function okError(
  message: string,
  retryable: boolean,
  status: number,
  code = 'INTERNAL_ERROR',
): Response {
  return jsonResponse(
    { ok: false, error: { code, message, retryable } },
    status,
  );
}

export interface FetchCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

export interface ChatFetchHandlers {
  readonly sessions?: () => Response | Promise<Response>;
  readonly history?: () => Response | Promise<Response>;
  readonly send?: (body: { message: string }) => Response | Promise<Response>;
  readonly reset?: () => Response | Promise<Response>;
  readonly pendingOrder?: () => Response | Promise<Response>;
  readonly order?: (orderId: string) => Response | Promise<Response>;
  readonly addToCart?: (body: {
    menuItemId: string;
    quantity: number;
  }) => Response | Promise<Response>;
}

function okPendingOrder(): Response {
  return jsonResponse({ ok: true, data: { order: null } });
}

/** Routes the browser adapter's relative `/api` URLs to per-endpoint handlers
 * and records every call so tests can assert request bodies and counts.
 */
export function createChatFetch(handlers: ChatFetchHandlers = {}): {
  readonly fetchImpl: typeof fetch;
  readonly calls: FetchCall[];
} {
  const calls: FetchCall[] = [];

  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push({ url, init });

    if (url === '/api/v1/sessions') {
      return (handlers.sessions ?? okSession)();
    }

    if (url === '/api/v1/session/reset') {
      return (handlers.reset ?? okSession)();
    }

    if (url === '/api/v1/messages') {
      if ((init?.method ?? 'GET') === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          message: string;
        };
        return (handlers.send ?? (() => okReply('Sounds good.')))(body);
      }

      return (handlers.history ?? (() => okHistory()))();
    }

    if (url === '/api/v1/cart/items' && init?.method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        menuItemId: string;
        quantity: number;
      };
      return (
        handlers.addToCart ??
        (() => jsonResponse({ ok: true, data: { cart: emptyCart } }))
      )(body);
    }

    if (url === '/api/v1/orders/pending') {
      return (handlers.pendingOrder ?? okPendingOrder)();
    }

    const orderMatch = /^\/api\/v1\/orders\/(ord_[0-9a-f-]+)$/.exec(url);
    if (orderMatch !== null) {
      const orderId = orderMatch[1] ?? '';
      return (
        handlers.order ??
        (() =>
          okError(
            'That order could not be found for this session.',
            false,
            404,
            'ORDER_NOT_FOUND',
          ))
      )(orderId);
    }

    return okError('The requested resource was not found.', false, 404, 'NOT_FOUND');
  });

  return { fetchImpl, calls };
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

/** A promise the test resolves manually, for asserting pending states. */
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}
