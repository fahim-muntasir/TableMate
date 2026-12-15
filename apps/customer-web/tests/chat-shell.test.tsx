import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChatShell } from '../components/chat/chat-shell';
import { createChatApi } from '../lib/chat/chat-api';
import { createOrderApi } from '../lib/orders/order-api';
import {
  assistantMessageFixture,
  createChatFetch,
  type ChatFetchHandlers,
  type FetchCall,
  deferred,
  okHistory,
  okReply,
  okSession,
  textResponse,
  userMessageFixture,
} from './chat-fixtures';

function renderChat(handlers: ChatFetchHandlers = {}) {
  const { fetchImpl, calls } = createChatFetch(handlers);
  const api = createChatApi({ fetchImpl });
  const orderApi = createOrderApi({ fetchImpl });
  const utils = render(<ChatShell api={api} orderApi={orderApi} />);

  return { ...utils, calls };
}

function messagePosts(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) => call.url === '/api/v1/messages' && call.init?.method === 'POST',
  );
}

function historyReads(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) =>
      call.url === '/api/v1/messages' &&
      (call.init?.method ?? 'GET') === 'GET',
  );
}

function resetPosts(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter((call) => call.url === '/api/v1/session/reset');
}

async function waitForEmptyChat(): Promise<void> {
  await screen.findByRole('heading', { name: 'Start a conversation' });
}

function composer(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Message' });
}

function typeDraft(value: string): void {
  fireEvent.change(composer(), { target: { value } });
}

describe('ChatShell', () => {
  it('shows a loading state until the session and history resolve', async () => {
    const sessions = deferred<Response>();
    renderChat({ sessions: () => sessions.promise });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading conversation...',
    );

    await act(async () => {
      sessions.resolve(okSession());
    });

    await waitForEmptyChat();
    expect(screen.queryByText('Loading conversation...')).toBeNull();
  });

  it('renders the restored conversation with user and assistant labels', async () => {
    renderChat({
      history: () => okHistory([userMessageFixture, assistantMessageFixture]),
    });

    expect(await screen.findByText(userMessageFixture.text)).toBeInTheDocument();
    expect(screen.getByText(assistantMessageFixture.text)).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('Waiter')).toBeInTheDocument();
  });

  it('shows the empty state and fills the composer from a suggestion', async () => {
    const { calls } = renderChat();
    await waitForEmptyChat();

    fireEvent.click(
      screen.getByRole('button', { name: 'What do you recommend?' }),
    );

    expect(composer()).toHaveValue('What do you recommend?');
    expect(messagePosts(calls)).toHaveLength(0);
  });

  it('sends a message and appends the assistant reply', async () => {
    const { calls } = renderChat({
      send: () => okReply('The biryani is excellent.'),
    });
    await waitForEmptyChat();

    typeDraft('Hello waiter');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText('The biryani is excellent.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Hello waiter')).toBeInTheDocument();
    expect(composer()).toHaveValue('');

    const posts = messagePosts(calls);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.init?.body).toBe(
      JSON.stringify({ message: 'Hello waiter' }),
    );
  });

  it('shows a pending state and disables the composer while waiting', async () => {
    const reply = deferred<Response>();
    renderChat({ send: () => reply.promise });
    await waitForEmptyChat();

    typeDraft('Is the biryani spicy?');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Waiter is typing...')).toBeInTheDocument();
    expect(composer()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled();

    await act(async () => {
      reply.resolve(okReply('It is mildly spicy.'));
    });

    expect(
      await screen.findByText('It is mildly spicy.'),
    ).toBeInTheDocument();
    expect(composer()).not.toBeDisabled();
  });

  it('sends only once when the form is submitted twice in one tick', async () => {
    const { calls } = renderChat();
    await waitForEmptyChat();
    typeDraft('Hello');

    const form = screen.getByRole('form', { name: 'Send a message' });

    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    expect(await screen.findByText('Sounds good.')).toBeInTheDocument();
    expect(messagePosts(calls)).toHaveLength(1);
  });

  it('sends on Enter and keeps Shift+Enter for a new line', async () => {
    const { calls } = renderChat();
    await waitForEmptyChat();

    typeDraft('Hello');
    fireEvent.keyDown(composer(), { key: 'Enter', shiftKey: true });

    expect(messagePosts(calls)).toHaveLength(0);
    expect(composer()).toHaveValue('Hello');

    fireEvent.keyDown(composer(), { key: 'Enter' });

    expect(await screen.findByText('Sounds good.')).toBeInTheDocument();
    expect(messagePosts(calls)).toHaveLength(1);
  });

  it('sends nothing for a blank draft', async () => {
    const { calls } = renderChat();
    await waitForEmptyChat();

    typeDraft('   ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.keyDown(composer(), { key: 'Enter' });

    expect(messagePosts(calls)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('rejects an over-long message locally with a safe message', async () => {
    const { calls } = renderChat();
    await waitForEmptyChat();

    typeDraft('a'.repeat(2_001));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/too long/i);
    expect(messagePosts(calls)).toHaveLength(0);
    expect(composer()).toHaveValue('a'.repeat(2_001));
  });

  it('shows a safe error when the conversation cannot load, then retries', async () => {
    let failing = true;
    renderChat({
      sessions: () => (failing ? textResponse('db down', 500) : okSession()),
      history: () => okHistory([assistantMessageFixture]),
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not start your chat right now. Please try again.',
    );
    expect(alert).not.toHaveTextContent('db down');

    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByText(assistantMessageFixture.text),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('restores the draft and never auto-resends after a failed send', async () => {
    let historyCalls = 0;
    const { calls } = renderChat({
      send: () => textResponse('provider exploded', 503),
      history: () => {
        historyCalls += 1;
        return okHistory([
          {
            role: 'assistant',
            text:
              historyCalls === 1
                ? 'Your earlier message was processed.'
                : 'Reloaded from the server.',
          },
        ]);
      },
    });
    await screen.findByText('Your earlier message was processed.');

    typeDraft('Hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not send your message right now. Please try again.',
    );
    expect(alert).not.toHaveTextContent('provider exploded');
    expect(composer()).toHaveValue('Hello');
    expect(messagePosts(calls)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Reload conversation' }));

    expect(
      await screen.findByText('Reloaded from the server.'),
    ).toBeInTheDocument();
    expect(messagePosts(calls)).toHaveLength(1);
    expect(historyReads(calls)).toHaveLength(2);
  });

  it('cancels the new-chat confirmation without resetting', async () => {
    const { calls } = renderChat({
      history: () => okHistory([assistantMessageFixture]),
    });
    await screen.findByText(assistantMessageFixture.text);

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(
      screen.getByRole('dialog', { name: 'Start a new conversation?' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(resetPosts(calls)).toHaveLength(0);
    expect(screen.getByText(assistantMessageFixture.text)).toBeInTheDocument();
  });

  it('starts a new chat through the existing reset endpoint', async () => {
    const { calls } = renderChat({
      history: () => okHistory([assistantMessageFixture]),
    });
    await screen.findByText(assistantMessageFixture.text);

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new chat' }));

    await waitForEmptyChat();

    const resets = resetPosts(calls);
    expect(resets).toHaveLength(1);
    expect(resets[0]?.init?.method).toBe('POST');
    expect(resets[0]?.init?.body).toBe('{}');
    expect(screen.queryByText(assistantMessageFixture.text)).toBeNull();
    expect(composer()).toHaveValue('');
  });

  it('keeps the transcript when a reset fails', async () => {
    const { calls } = renderChat({
      history: () => okHistory([assistantMessageFixture]),
      reset: () => textResponse('reset unavailable', 503),
    });
    await screen.findByText(assistantMessageFixture.text);

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new chat' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not start a new conversation right now. Please try again.',
    );
    expect(alert).not.toHaveTextContent('reset unavailable');
    expect(screen.getByText(assistantMessageFixture.text)).toBeInTheDocument();
    expect(resetPosts(calls)).toHaveLength(1);
  });

  it('blocks a new chat while a turn is pending', async () => {
    const reply = deferred<Response>();
    renderChat({ send: () => reply.promise });
    await waitForEmptyChat();

    typeDraft('Hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled();

    await act(async () => {
      reply.resolve(okReply('Done.'));
    });
  });

  it('reloads the server history on a fresh mount', async () => {
    const first = renderChat();
    await waitForEmptyChat();
    typeDraft('Hello');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Sounds good.');
    first.unmount();

    const { calls } = renderChat({
      history: () =>
        okHistory([
          { role: 'user', text: 'Hello' },
          { role: 'assistant', text: 'Sounds good.' },
        ]),
    });

    expect(await screen.findByText('Sounds good.')).toBeInTheDocument();
    expect(historyReads(calls)).toHaveLength(1);
  });

  it('renders malicious user and assistant text as text only', async () => {
    const { container } = renderChat({
      history: () =>
        okHistory([
          { role: 'user', text: '<script>alert(1)</script>' },
          {
            role: 'assistant',
            text: '<img src=x onerror=alert(1)>',
          },
        ]),
    });

    expect(
      await screen.findByText('<script>alert(1)</script>'),
    ).toBeInTheDocument();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('links to the cart from the chat header', async () => {
    renderChat();
    await waitForEmptyChat();

    expect(screen.getByRole('link', { name: 'Cart' })).toHaveAttribute(
      'href',
      '/cart',
    );
  });

  it('does not turn ordinary order talk into order controls', async () => {
    renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Would you like me to place your order? Reply yes to confirm.',
          },
        ]),
    });

    expect(
      await screen.findByText(
        'Would you like me to place your order? Reply yes to confirm.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });
});
