import type { OrderData } from '@tablemate/contracts';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChatShell } from '../components/chat/chat-shell';
import { createChatApi } from '../lib/chat/chat-api';
import { createOrderApi } from '../lib/orders/order-api';
import {
  createChatFetch,
  deferred,
  okError,
  okHistory,
  okReply,
  okSession,
  textResponse,
  type ChatFetchHandlers,
  type FetchCall,
} from './chat-fixtures';
import {
  cancelledOrderFixture,
  confirmedOrderFixture,
  okOrder,
  okPending,
  orderIdFixture,
  pendingOrderFixture,
} from './store-fixtures';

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

function pendingReads(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter((call) => call.url === '/api/v1/orders/pending');
}

function orderReads(calls: readonly FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) =>
      call.url === `/api/v1/orders/${orderIdFixture}` &&
      (call.init?.method ?? 'GET') === 'GET',
  );
}

async function waitForEmptyChat(): Promise<void> {
  await screen.findByRole('heading', { name: 'Start a conversation' });
}

async function waitForPendingPanel(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Order status' });
}

function composer(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Message' });
}

describe('chat order panel', () => {
  it('shows the pending panel only from the backend pending endpoint', async () => {
    renderChat({ pendingOrder: () => okPending(pendingOrderFixture) });
    await waitForEmptyChat();

    const panel = await waitForPendingPanel();
    expect(
      within(panel).getByText('Order awaiting confirmation'),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText('Awaiting confirmation'),
    ).toBeInTheDocument();
    expect(within(panel).getAllByText('BDT 610.00')).toHaveLength(2);
    expect(within(panel).getByText(/Confirm before/)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Fill yes' })).toBeEnabled();
    expect(within(panel).getByRole('button', { name: 'Fill no' })).toBeEnabled();
  });

  it('fills yes or no without sending a turn', async () => {
    const { calls } = renderChat({
      pendingOrder: () => okPending(pendingOrderFixture),
    });
    await waitForEmptyChat();
    const panel = await waitForPendingPanel();

    fireEvent.click(within(panel).getByRole('button', { name: 'Fill yes' }));
    expect(composer()).toHaveValue('yes');
    expect(messagePosts(calls)).toHaveLength(0);

    fireEvent.click(within(panel).getByRole('button', { name: 'Fill no' }));
    expect(composer()).toHaveValue('no');
    expect(messagePosts(calls)).toHaveLength(0);
  });

  it('never shows order controls from assistant text alone', async () => {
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
    expect(screen.queryByText('Order awaiting confirmation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fill yes' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });

  it('confirms through the normal chat turn and reads the order back', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    const { calls } = renderChat({
      pendingOrder: () => okPending(pending),
      send: () => {
        pending = null;
        return okReply(
          `Your order is confirmed. Order ID: ${orderIdFixture}. Total: BDT 610.00.`,
        );
      },
      order: (orderId) => okOrder({ ...confirmedOrderFixture, orderId }),
    });
    await waitForEmptyChat();
    await waitForPendingPanel();

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText(
        `Your order is confirmed. Order ID: ${orderIdFixture}. Total: BDT 610.00.`,
      ),
    ).toBeInTheDocument();
    const panel = await waitForPendingPanel();
    expect(
      within(panel).getByText('Confirmed', { exact: true }),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/^Confirmed /)).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: 'View order details' }),
    ).toHaveAttribute('href', `/orders/${orderIdFixture}`);

    const [post] = messagePosts(calls);
    expect(post?.init?.body).toBe(JSON.stringify({ message: 'yes' }));
    expect(pendingReads(calls).length).toBeGreaterThanOrEqual(2);
    expect(orderReads(calls).length).toBeGreaterThanOrEqual(1);
    expect(String(post?.init?.body)).not.toContain('confirmation');
    expect(document.body.textContent ?? '').not.toMatch(/conf_/);
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });

  it('does not create a second confirmation after a repeated yes', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    let sends = 0;
    const { calls } = renderChat({
      pendingOrder: () => okPending(pending),
      send: () => {
        sends += 1;
        pending = null;
        return okReply(
          sends === 1
            ? `Your order is confirmed. Order ID: ${orderIdFixture}. Total: BDT 610.00.`
            : 'That order confirmation has already been resolved. Create a new order draft to start another confirmation.',
        );
      },
      order: (orderId) => okOrder({ ...confirmedOrderFixture, orderId }),
    });
    await waitForEmptyChat();
    await waitForPendingPanel();

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(
      `Your order is confirmed. Order ID: ${orderIdFixture}. Total: BDT 610.00.`,
    );

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText(
        'That order confirmation has already been resolved. Create a new order draft to start another confirmation.',
      ),
    ).toBeInTheDocument();

    const panel = await waitForPendingPanel();
    expect(
      within(panel).getByText('Confirmed', { exact: true }),
    ).toBeInTheDocument();
    expect(messagePosts(calls)).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });

  it('shows a cancelled order after a stale-confirmation error', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    renderChat({
      pendingOrder: () => okPending(pending),
      send: () => {
        pending = null;
        return okError(
          'The cart changed after this order draft was created. Please create a new draft.',
          false,
          500,
          'INTERNAL_ERROR',
        );
      },
      order: (orderId) => okOrder({ ...cancelledOrderFixture, orderId }),
    });
    await waitForEmptyChat();
    await waitForPendingPanel();

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'The cart changed after this order draft was created. Please create a new draft.',
    );
    expect(alert).not.toHaveTextContent('conf_');

    const panel = await waitForPendingPanel();
    expect(
      within(panel).getByText('Cancelled', { exact: true }),
    ).toBeInTheDocument();
    expect(within(panel).queryByText('Confirmed')).toBeNull();
    expect(composer()).toHaveValue('yes');
  });

  it('never claims success when the confirmation request fails', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    renderChat({
      pendingOrder: () => okPending(pending),
      send: () => textResponse('provider exploded', 503),
    });
    await waitForEmptyChat();
    await waitForPendingPanel();

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not send your message right now. Please try again.',
    );
    expect(alert).not.toHaveTextContent('provider exploded');

    // The backend never confirmed the order, so the pending panel remains.
    expect(pending).toBe(pendingOrderFixture);
    const panel = await waitForPendingPanel();
    expect(
      within(panel).getByText('Order awaiting confirmation'),
    ).toBeInTheDocument();
    expect(within(panel).queryByText('Confirmed')).toBeNull();
  });

  it('refreshes the order state manually', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    let resolved = cancelledOrderFixture;
    renderChat({
      pendingOrder: () => okPending(pending),
      order: () => okOrder(resolved),
    });
    await waitForEmptyChat();
    const panel = await waitForPendingPanel();

    pending = null;
    resolved = { ...cancelledOrderFixture, status: 'CANCELLED' };
    fireEvent.click(
      within(panel).getByRole('button', { name: 'Refresh order status' }),
    );

    expect(
      await within(panel).findByText('Cancelled', { exact: true }),
    ).toBeInTheDocument();
  });

  it('clears the order panel after a successful new chat', async () => {
    let pending: OrderData | null = pendingOrderFixture;
    const { calls } = renderChat({
      pendingOrder: () => okPending(pending),
      reset: () => {
        pending = null;
        return okSession();
      },
    });
    await waitForEmptyChat();
    await waitForPendingPanel();

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new chat' }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Order status' })).toBeNull();
    });
    expect(
      calls.some((call) => call.url === '/api/v1/session/reset'),
    ).toBe(true);
  });

  it('keeps the pending panel when a turn is in flight', async () => {
    const reply = deferred<Response>();
    let pending: OrderData | null = pendingOrderFixture;
    renderChat({
      pendingOrder: () => okPending(pending),
      send: () => reply.promise,
      order: (orderId) => okOrder({ ...confirmedOrderFixture, orderId }),
    });
    await waitForEmptyChat();
    const panel = await waitForPendingPanel();

    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      within(panel).getByRole('button', { name: 'Fill yes' }),
    ).toBeDisabled();
    expect(
      within(panel).getByRole('button', { name: /refresh/i }),
    ).toBeDisabled();

    await act(async () => {
      pending = null;
      reply.resolve(okReply('Your order is confirmed.'));
    });
  });
});
