import type { FoodCardData, PresentationBlock } from '@tablemate/contracts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChatShell } from '../components/chat/chat-shell';
import { createCartApi } from '../lib/cart/cart-api';
import { createChatApi } from '../lib/chat/chat-api';
import { createOrderApi } from '../lib/orders/order-api';
import {
  assistantMessageFixture,
  createChatFetch,
  type ChatFetchHandlers,
  type FetchCall,
  deferred,
  jsonResponse,
  okError,
  okHistory,
  okReply,
  okSession,
  textResponse,
  userMessageFixture,
} from './chat-fixtures';
import { cartFixture } from './store-fixtures';

function renderChat(handlers: ChatFetchHandlers = {}) {
  const { fetchImpl, calls } = createChatFetch(handlers);
  const api = createChatApi({ fetchImpl });
  const orderApi = createOrderApi({ fetchImpl });
  const cartApi = createCartApi({ fetchImpl });
  const utils = render(
    <ChatShell api={api} orderApi={orderApi} cartApi={cartApi} />,
  );

  return { ...utils, calls };
}

const samosaFoodCard: FoodCardData = {
  menuItemId: 'vegetable_samosa',
  name: 'Vegetable Samosa',
  description: 'Crisp pastry filled with spiced potato and green peas.',
  priceCents: 15_000,
  currency: 'BDT',
  available: true,
  isVegetarian: true,
  isSpicy: false,
  dietaryTags: ['vegetarian', 'halal'],
  allergens: ['gluten'],
};

function foodCardsBlock(): PresentationBlock {
  return {
    type: 'food_cards',
    title: 'Matching dishes',
    items: [samosaFoodCard],
    truncated: false,
  };
}

function messagePosts(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) => call.url === '/api/v1/messages' && call.init?.method === 'POST',
  );
}

function cartAddPosts(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) =>
      call.url === '/api/v1/cart/items' && call.init?.method === 'POST',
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

  it('renders backend presentation blocks from history and new replies', async () => {
    renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Here are matching dishes.',
            blocks: [foodCardsBlock()],
          },
        ]),
      send: () =>
        okReply('Added a recommendation.', [
          {
            type: 'suggested_replies',
            choices: [
              { label: 'Show starters', message: 'Show me the starters.' },
            ],
          },
        ]),
    });

    expect(await screen.findByText('Matching dishes')).toBeInTheDocument();
    expect(screen.getByText('Vegetable Samosa')).toBeInTheDocument();
    expect(screen.getByText('BDT 150.00')).toBeInTheDocument();

    typeDraft('Recommend something');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Added a recommendation.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show starters' }),
    ).toBeInTheDocument();
  });

  it('fills and focuses the composer from a suggested reply without sending', async () => {
    const { calls } = renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Choose a next step.',
            blocks: [
              {
                type: 'suggested_replies',
                choices: [
                  { label: 'Show starters', message: 'Show me the starters.' },
                ],
              },
            ],
          },
        ]),
    });

    await screen.findByText('Choose a next step.');
    fireEvent.click(screen.getByRole('button', { name: 'Show starters' }));

    expect(composer()).toHaveValue('Show me the starters.');
    expect(composer()).toHaveFocus();
    expect(messagePosts(calls)).toHaveLength(0);
  });

  it('fills only yes/no confirmation choices and never confirms from a button', async () => {
    const { calls } = renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Please confirm.',
            blocks: [
              {
                type: 'suggested_replies',
                choices: [
                  { label: 'Confirm order', message: 'yes' },
                  { label: 'Cancel order', message: 'no' },
                ],
              },
            ],
          },
        ]),
    });

    await screen.findByText('Please confirm.');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm order' }));

    expect(composer()).toHaveValue('yes');
    expect(messagePosts(calls)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(composer()).toHaveValue('no');
    expect(messagePosts(calls)).toHaveLength(0);
  });

  it('opens an accessible food detail dialog and closes it with Escape', async () => {
    renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Try these.',
            blocks: [foodCardsBlock()],
          },
        ]),
    });

    await screen.findByText('Try these.');
    fireEvent.click(
      screen.getByRole('button', { name: 'View details for Vegetable Samosa' }),
    );

    const dialog = screen.getByRole('dialog', { name: 'Vegetable Samosa' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText(/Gluten/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/not a safety guarantee/i),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds a dish to the backend cart and shows the authoritative success result', async () => {
    const { calls } = renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Try these.',
            blocks: [foodCardsBlock()],
          },
        ]),
      addToCart: () => jsonResponse({ ok: true, data: { cart: cartFixture } }),
    });

    await screen.findByText('Try these.');
    fireEvent.click(
      screen.getByRole('button', { name: 'Add Vegetable Samosa to cart' }),
    );

    expect(await screen.findByText('Added to your cart.')).toBeInTheDocument();
    const posts = cartAddPosts(calls);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.init?.body).toBe(
      JSON.stringify({ menuItemId: 'vegetable_samosa', quantity: 1 }),
    );
    expect(messagePosts(calls)).toHaveLength(0);
  });

  it('guards an add-to-cart click while a request is pending', async () => {
    const pending = deferred<Response>();
    const { calls } = renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Try these.',
            blocks: [foodCardsBlock()],
          },
        ]),
      addToCart: () => pending.promise,
    });

    await screen.findByText('Try these.');
    const addButton = screen.getByRole('button', {
      name: 'Add Vegetable Samosa to cart',
    });
    fireEvent.click(addButton);
    fireEvent.click(addButton);

    expect(addButton).toBeDisabled();
    expect(addButton).toHaveTextContent('Adding...');
    expect(cartAddPosts(calls)).toHaveLength(1);

    await act(async () => {
      pending.resolve(jsonResponse({ ok: true, data: { cart: cartFixture } }));
    });
    expect(await screen.findByText('Added to your cart.')).toBeInTheDocument();
  });

  it('shows a safe add-to-cart error without mutating local cart state', async () => {
    renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Try these.',
            blocks: [foodCardsBlock()],
          },
        ]),
      addToCart: () =>
        okError(
          'That item is not available right now.',
          false,
          409,
          'ITEM_UNAVAILABLE',
        ),
    });

    await screen.findByText('Try these.');
    fireEvent.click(
      screen.getByRole('button', { name: 'Add Vegetable Samosa to cart' }),
    );

    const alerts = await screen.findAllByRole('alert');
    expect(
      alerts.some((alert) =>
        alert.textContent?.includes('That item is not available right now.'),
      ),
    ).toBe(true);
  });

  it('renders inline cart and order summaries with backend values only', async () => {
    renderChat({
      history: () =>
        okHistory([
          {
            role: 'assistant',
            text: 'Here is your order.',
            blocks: [
              { type: 'cart_summary', cart: cartFixture },
              {
                type: 'order_summary',
                order: {
                  orderId: 'ord_11111111-1111-4111-8111-111111111111',
                  status: 'PENDING_CONFIRMATION',
                  lines: [
                    {
                      menuItemId: 'chicken_biryani',
                      name: 'Chicken Biryani',
                      quantity: 1,
                      unitPriceCents: 45_000,
                      lineTotalCents: 45_000,
                    },
                  ],
                  itemCount: 1,
                  subtotalCents: 45_000,
                  totalCents: 45_000,
                  currency: 'BDT',
                  createdAt: '2026-12-14T06:00:00.000Z',
                  updatedAt: '2026-12-14T06:00:00.000Z',
                  expiresAt: '2026-12-14T06:10:00.000Z',
                  confirmedAt: null,
                  cancelledAt: null,
                },
              },
            ],
          },
        ]),
    });

    expect(await screen.findByText('Your cart')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Cart summary' })).toHaveTextContent(
      'BDT 610.00',
    );
    expect(
      screen.getByRole('region', { name: 'Order summary' }),
    ).toHaveTextContent('BDT 450.00');
    expect(
      screen.getByRole('link', { name: 'View order details' }),
    ).toHaveAttribute(
      'href',
      '/orders/ord_11111111-1111-4111-8111-111111111111',
    );
    expect(
      screen.queryByRole('button', { name: /^confirm$/i }),
    ).toBeNull();
  });
});
