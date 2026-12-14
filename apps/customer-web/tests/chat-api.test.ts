import { describe, expect, it, vi } from 'vitest';
import {
  CHAT_INVALID_MESSAGE,
  CHAT_TOO_LONG_MESSAGE,
  createChatApi,
} from '../lib/chat/chat-api';
import { WebApiError } from '../lib/web-api-error';
import {
  assistantMessageFixture,
  createChatFetch,
  jsonResponse,
  okError,
  okHistory,
  okReply,
  okSession,
  sessionStateFixture,
  textResponse,
  userMessageFixture,
} from './chat-fixtures';

function apiWith(fetchImpl: typeof fetch) {
  return createChatApi({ fetchImpl });
}

describe('chat api', () => {
  it('creates or resumes the guest session with an empty strict body', async () => {
    const { fetchImpl, calls } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.ensureSession()).resolves.toEqual(sessionStateFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/sessions');
    expect(call?.init?.method).toBe('POST');
    expect(call?.init?.body).toBe('{}');
    expect(call?.init?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(call?.init?.credentials).toBe('same-origin');
    expect(call?.init?.cache).toBe('no-store');
  });

  it('loads projected history from the message endpoint', async () => {
    const messages = [userMessageFixture, assistantMessageFixture];
    const { fetchImpl, calls } = createChatFetch({
      history: () => okHistory(messages),
    });
    const api = apiWith(fetchImpl);

    await expect(api.loadHistory()).resolves.toEqual(messages);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/messages');
    expect(call?.init?.method).toBe('GET');
    expect(call?.init?.body).toBeUndefined();
    expect(call?.init?.headers).toEqual({ accept: 'application/json' });
    expect(call?.init?.credentials).toBe('same-origin');
    expect(call?.init?.cache).toBe('no-store');
  });

  it('sends exactly one message field and returns the assistant reply', async () => {
    const { fetchImpl, calls } = createChatFetch({
      send: () => okReply('Try the biryani.'),
    });
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('  hello  ')).resolves.toEqual({
      role: 'assistant',
      text: 'Try the biryani.',
    });

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/messages');
    expect(call?.init?.method).toBe('POST');
    expect(call?.init?.body).toBe(JSON.stringify({ message: 'hello' }));
  });

  it('resets the session through the existing reset endpoint', async () => {
    const { fetchImpl, calls } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.resetSession()).resolves.toEqual(sessionStateFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/session/reset');
    expect(call?.init?.method).toBe('POST');
    expect(call?.init?.body).toBe('{}');
  });

  it('preserves the API safe message and retryable flag', async () => {
    const { fetchImpl } = createChatFetch({
      send: () =>
        okError('Your message could not be processed.', false, 400, 'VALIDATION_ERROR'),
    });
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('hello')).rejects.toMatchObject({
      customerMessage: 'Your message could not be processed.',
      retryable: false,
    });
  });

  it('maps an expired cookie to a fixed recovery message', async () => {
    const { fetchImpl } = createChatFetch({
      history: () =>
        okError('A valid guest session is required.', false, 401, 'UNAUTHORIZED'),
    });
    const api = apiWith(fetchImpl);

    try {
      await api.loadHistory();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'Your guest session has expired. Please reload the page to continue.',
      );
      expect((error as WebApiError).retryable).toBe(false);
    }
  });

  it('rejects a reply that is not an assistant message', async () => {
    const { fetchImpl } = createChatFetch({
      send: () =>
        jsonResponse({
          ok: true,
          data: { message: { role: 'system', text: 'internal prompt' } },
        }),
    });
    const api = apiWith(fetchImpl);

    try {
      await api.sendMessage('hello');
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not send your message right now. Please try again.',
      );
      expect(String(error)).not.toContain('internal prompt');
    }
  });

  it('rejects a valid reply that is not from the assistant', async () => {
    const { fetchImpl } = createChatFetch({
      send: () =>
        jsonResponse({
          ok: true,
          data: { message: { role: 'user', text: 'Mirrored turn' } },
        }),
    });
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('hello')).rejects.toMatchObject({
      customerMessage:
        'We could not send your message right now. Please try again.',
      retryable: true,
    });
  });

  it('maps a non-JSON server failure to a safe retryable message', async () => {
    const { fetchImpl } = createChatFetch({
      history: () => textResponse('upstream exploded', 500),
    });
    const api = apiWith(fetchImpl);

    try {
      await api.loadHistory();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).not.toContain(
        'upstream exploded',
      );
      expect((error as WebApiError).retryable).toBe(true);
    }
  });

  it('maps a network or timeout failure without leaking details', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    const api = apiWith(fetchImpl);

    try {
      await api.sendMessage('hello');
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not send your message right now. Please try again.',
      );
      expect((error as WebApiError).retryable).toBe(true);
      expect(String(error)).not.toContain('aborted');
    }
  });

  it('rejects an empty message before calling the API', async () => {
    const { fetchImpl, calls } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('   ')).rejects.toMatchObject({
      customerMessage: CHAT_INVALID_MESSAGE,
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('rejects an over-long message before calling the API', async () => {
    const { fetchImpl, calls } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('a'.repeat(2_001))).rejects.toMatchObject({
      customerMessage: CHAT_TOO_LONG_MESSAGE,
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('accepts a message at the maximum length', async () => {
    const { fetchImpl } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.sendMessage('a'.repeat(2_000))).resolves.toMatchObject({
      role: 'assistant',
    });
  });

  it('returns an empty history when the backend has no messages', async () => {
    const { fetchImpl } = createChatFetch();
    const api = apiWith(fetchImpl);

    await expect(api.loadHistory()).resolves.toEqual([]);
  });
});
