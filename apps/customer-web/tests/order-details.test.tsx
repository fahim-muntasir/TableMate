import type { OrderData } from '@tablemate/contracts';
import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderDetailsView } from '../components/order/order-details-view';
import { createOrderApi } from '../lib/orders/order-api';
import { deferred, okError, textResponse } from './chat-fixtures';
import {
  cancelledOrderFixture,
  confirmedOrderFixture,
  createStoreFetch,
  draftOrderFixture,
  okOrder,
  orderIdFixture,
  pendingOrderFixture,
  type StoreFetchHandlers,
} from './store-fixtures';

function renderDetails(
  orderId: string = orderIdFixture,
  handlers: StoreFetchHandlers = {},
) {
  const { fetchImpl, calls } = createStoreFetch(handlers);
  const api = createOrderApi({ fetchImpl });
  const utils = render(<OrderDetailsView orderId={orderId} api={api} />);

  return { ...utils, calls };
}

async function waitForOrder(): Promise<void> {
  await screen.findByRole('heading', { name: `Order ${orderIdFixture}` });
}

describe('OrderDetailsView', () => {
  it('shows a loading state until the order resolves', async () => {
    const order = deferred<Response>();
    renderDetails(orderIdFixture, { order: () => order.promise });

    expect(screen.getByText('Loading order...')).toBeInTheDocument();

    await act(async () => {
      order.resolve(okOrder(pendingOrderFixture));
    });

    await waitForOrder();
    expect(screen.queryByText('Loading order...')).toBeNull();
  });

  it('renders a pending order and links confirmation back to chat', async () => {
    renderDetails(orderIdFixture, {
      order: () => okOrder(pendingOrderFixture),
    });
    await waitForOrder();

    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument();
    const totals = screen.getByLabelText('Order totals');
    expect(within(totals).getAllByText('BDT 610.00')).toHaveLength(2);
    expect(screen.getByText('Confirmation expires')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Confirm in chat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });

  it('renders a confirmed order with its confirmed timestamp', async () => {
    renderDetails(orderIdFixture, {
      order: () => okOrder(confirmedOrderFixture),
    });
    await waitForOrder();

    expect(screen.getByText('Confirmed', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.queryByRole('link', { name: 'Confirm in chat' }),
    ).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to menu' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('renders a cancelled order', async () => {
    renderDetails(orderIdFixture, {
      order: () => okOrder(cancelledOrderFixture),
    });
    await waitForOrder();

    expect(screen.getByText('Cancelled', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.queryByRole('link', { name: 'Confirm in chat' }),
    ).toBeNull();
  });

  it('renders a draft order without confirmation metadata', async () => {
    renderDetails(orderIdFixture, { order: () => okOrder(draftOrderFixture) });
    await waitForOrder();

    expect(screen.getByText('Draft', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByText('Confirmation expires')).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'Confirm in chat' }),
    ).toBeNull();
  });

  it('shows a safe not-found state without a retry action', async () => {
    renderDetails(orderIdFixture, {
      order: () =>
        okError(
          'That order could not be found for this session.',
          false,
          404,
          'ORDER_NOT_FOUND',
        ),
    });

    expect(await screen.findByText('Order not found')).toBeInTheDocument();
    expect(
      screen.getByText('That order could not be found for this session.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to menu' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('shows the fixed session message on a 401', async () => {
    renderDetails(orderIdFixture, {
      order: () =>
        okError(
          'A valid guest session is required.',
          false,
          401,
          'UNAUTHORIZED',
        ),
    });

    expect(await screen.findByText('Order unavailable')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Your guest session has expired. Please reload the page to continue.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('rejects an invalid order ID without calling the API', async () => {
    const { calls } = renderDetails('not-an-order');

    expect(await screen.findByText('Order unavailable')).toBeInTheDocument();
    expect(
      screen.getByText('That order link is not valid.'),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('maps a server failure to a safe retryable message', async () => {
    renderDetails(orderIdFixture, {
      order: () => textResponse('database exploded', 500),
    });

    expect(await screen.findByText('Order unavailable')).toBeInTheDocument();
    expect(
      screen.getByText(
        'We could not load that order right now. Please try again.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('database exploded')).toBeNull();
  });

  it('renders a malicious item name as text, never as HTML', async () => {
    const malicious: OrderData = {
      ...confirmedOrderFixture,
      lines: [
        {
          menuItemId: 'borhani',
          name: '<img src=x onerror=alert(1)>',
          quantity: 1,
          unitPriceCents: 8_000,
          lineTotalCents: 8_000,
        },
      ],
      itemCount: 1,
      subtotalCents: 8_000,
      totalCents: 8_000,
    };
    const { container } = renderDetails(orderIdFixture, {
      order: () => okOrder(malicious),
    });
    await waitForOrder();

    expect(
      screen.getByText('<img src=x onerror=alert(1)>'),
    ).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('never exposes a confirmation identifier', async () => {
    renderDetails(orderIdFixture, {
      order: () => okOrder(confirmedOrderFixture),
    });
    await waitForOrder();

    expect(document.body.textContent ?? '').not.toMatch(/conf_/);
  });
});
