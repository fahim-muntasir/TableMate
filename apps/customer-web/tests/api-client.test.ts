import { describe, expect, it, vi } from 'vitest';
import { WebApiError, createApiClient } from '../lib/api/client';
import { menuFixture, restaurantFixture } from './fixtures';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function textResponse(body: string, status: number): Response {
  return new Response(body, { status });
}

describe('api client', () => {
  it('returns validated menu data from the success envelope', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, data: menuFixture }),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    await expect(client.getMenu()).resolves.toEqual(menuFixture);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/api/v1/menu');
    expect(init?.headers).toEqual({ accept: 'application/json' });
    expect(init?.cache).toBe('no-store');
  });

  it('returns validated restaurant data', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, data: restaurantFixture }),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test/',
      fetchImpl,
    });

    await expect(client.getRestaurant()).resolves.toEqual(restaurantFixture);

    const [url] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/api/v1/restaurant');
  });

  it('uses the API error message and retryable flag', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        {
          ok: false,
          error: {
            code: 'NOT_FOUND',
            message: 'That restaurant does not exist.',
            retryable: false,
          },
        },
        404,
      ),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    try {
      await client.getRestaurant();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'That restaurant does not exist.',
      );
      expect((error as WebApiError).retryable).toBe(false);
    }
  });

  it('rejects a response that violates the shared contract', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, data: { items: 'not-an-array' } }),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    await expect(client.getMenu()).rejects.toMatchObject({
      customerMessage:
        'We could not load the menu right now. Please try again.',
      retryable: true,
    });
  });

  it('maps a non-JSON server failure to a retryable message', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      textResponse('upstream exploded', 500),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    try {
      await client.getMenu();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).not.toContain(
        'upstream exploded',
      );
      expect((error as WebApiError).retryable).toBe(true);
    }
  });

  it('marks a 429 without an envelope as retryable', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      textResponse('slow down', 429),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    await expect(client.getRestaurant()).rejects.toMatchObject({
      retryable: true,
    });
  });

  it('never leaks the raw payload in the error message', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, data: { secret: 'do-not-leak' } }),
    );
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    try {
      await client.getMenu();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(String(error)).not.toContain('do-not-leak');
    }
  });

  it('maps a network failure to the safe fallback message', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('ECONNREFUSED 127.0.0.1:3001');
    });
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl,
    });

    try {
      await client.getMenu();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not load the menu right now. Please try again.',
      );
      expect(String(error)).not.toContain('ECONNREFUSED');
    }
  });
});
