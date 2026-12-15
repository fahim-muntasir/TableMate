import type { CartData } from '@tablemate/contracts';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CartView } from '../components/cart/cart-view';
import { createCartApi } from '../lib/cart/cart-api';
import { createOrderApi } from '../lib/orders/order-api';
import {
  deferred,
  okError,
  textResponse,
} from './chat-fixtures';
import {
  cartFixture,
  createStoreFetch,
  emptyCartFixture,
  okCart,
  okPending,
  pendingOrderFixture,
  type StoreCall,
  type StoreFetchHandlers,
} from './store-fixtures';

function renderCart(handlers: StoreFetchHandlers = {}) {
  const { fetchImpl, calls } = createStoreFetch(handlers);
  const api = createCartApi({ fetchImpl });
  const orderApi = createOrderApi({ fetchImpl });
  const utils = render(<CartView api={api} orderApi={orderApi} />);

  return { ...utils, calls };
}

function cartReads(calls: readonly StoreCall[]): string[] {
  return calls.map((call) => call.url).filter((url) => url === '/api/v1/cart');
}

function updates(calls: readonly StoreCall[]) {
  return calls.filter(
    (call) =>
      call.url.startsWith('/api/v1/cart/items/') &&
      call.init?.method === 'PATCH',
  );
}

function removals(calls: readonly StoreCall[]) {
  return calls.filter(
    (call) =>
      call.url.startsWith('/api/v1/cart/items/') &&
      call.init?.method === 'DELETE',
  );
}

async function waitForCart(): Promise<void> {
  await screen.findByText('Chicken Biryani');
}

describe('CartView', () => {
  it('shows a loading state until the cart resolves', async () => {
    const cart = deferred<Response>();
    renderCart({ cart: () => cart.promise });

    expect(screen.getByText('Loading your cart...')).toBeInTheDocument();

    await act(async () => {
      cart.resolve(okCart(cartFixture));
    });

    await waitForCart();
    expect(screen.queryByText('Loading your cart...')).toBeNull();
  });

  it('renders backend quantities, line totals, and totals', async () => {
    renderCart();
    await waitForCart();

    expect(screen.getByText('Borhani')).toBeInTheDocument();
    expect(screen.getAllByText('BDT 450.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('BDT 160.00').length).toBeGreaterThan(0);

    const totals = screen.getByLabelText('Cart totals');
    expect(within(totals).getByText('3')).toBeInTheDocument();
    expect(within(totals).getAllByText('BDT 610.00')).toHaveLength(2);
  });

  it('increases a quantity with the absolute next value', async () => {
    const updated: CartData = {
      ...cartFixture,
      lines: cartFixture.lines.map((line) =>
        line.menuItemId === 'borhani'
          ? { ...line, quantity: 3, lineTotalCents: 24_000 }
          : line,
      ),
      itemCount: 4,
      subtotalCents: 69_000,
      totalCents: 69_000,
    };
    const { calls } = renderCart({ update: () => okCart(updated) });
    await waitForCart();

    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Borhani quantity' }),
    );

    expect(await screen.findByText('BDT 240.00')).toBeInTheDocument();
    const [call] = updates(calls);
    expect(call?.url).toBe('/api/v1/cart/items/borhani');
    expect(call?.init?.body).toBe(JSON.stringify({ quantity: 3 }));
  });

  it('decreases a quantity with the absolute next value', async () => {
    const updated: CartData = {
      ...cartFixture,
      lines: cartFixture.lines.map((line) =>
        line.menuItemId === 'borhani'
          ? { ...line, quantity: 1, lineTotalCents: 8_000 }
          : line,
      ),
      itemCount: 2,
      subtotalCents: 53_000,
      totalCents: 53_000,
    };
    const { calls } = renderCart({ update: () => okCart(updated) });
    await waitForCart();

    fireEvent.click(
      screen.getByRole('button', { name: 'Decrease Borhani quantity' }),
    );

    await waitFor(() => {
      const [call] = updates(calls);
      expect(call?.init?.body).toBe(JSON.stringify({ quantity: 1 }));
    });
  });

  it('removes a line and renders the cart the backend returns', async () => {
    const updated: CartData = {
      ...cartFixture,
      lines: cartFixture.lines.filter(
        (line) => line.menuItemId !== 'borhani',
      ),
      itemCount: 1,
      subtotalCents: 45_000,
      totalCents: 45_000,
    };
    const { calls } = renderCart({ remove: () => okCart(updated) });
    await waitForCart();

    const line = screen.getByText('Borhani').closest('li');
    fireEvent.click(within(line as HTMLElement).getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(screen.queryByText('Borhani')).toBeNull();
    });
    const [call] = removals(calls);
    expect(call?.url).toBe('/api/v1/cart/items/borhani');
    expect(call?.init?.body).toBeUndefined();
  });

  it('sends only one mutation when controls are clicked twice in one tick', async () => {
    const mutation = deferred<Response>();
    const { calls } = renderCart({ update: () => mutation.promise });
    await waitForCart();

    const increase = screen.getByRole('button', {
      name: 'Increase Borhani quantity',
    });
    fireEvent.click(increase);
    fireEvent.click(increase);

    expect(updates(calls)).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Increase Borhani quantity' }),
    ).toBeDisabled();

    await act(async () => {
      mutation.resolve(okCart(cartFixture));
    });
  });

  it('keeps the previous authoritative cart when a mutation fails', async () => {
    renderCart({ update: () => textResponse('database exploded', 503) });
    await waitForCart();

    fireEvent.click(
      screen.getByRole('button', { name: 'Increase Borhani quantity' }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not update that item right now. Please try again.',
    );
    expect(alert).not.toHaveTextContent('database exploded');

    const totals = screen.getByLabelText('Cart totals');
    expect(within(totals).getAllByText('BDT 610.00')).toHaveLength(2);
    expect(screen.queryByText('BDT 240.00')).toBeNull();
  });

  it('refreshes the cart on window focus', async () => {
    const { calls } = renderCart();
    await waitForCart();

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => {
      expect(cartReads(calls)).toHaveLength(2);
    });
  });

  it('shows the session state instead of an empty cart on a 401', async () => {
    renderCart({
      cart: () =>
        okError(
          'A valid guest session is required.',
          false,
          401,
          'UNAUTHORIZED',
        ),
    });

    expect(
      await screen.findByText('Start a chat to use your cart'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Chat with the waiter' }),
    ).toHaveAttribute('href', '/chat');
  });

  it('shows the authoritative pending order banner', async () => {
    renderCart({ pending: () => okPending(pendingOrderFixture) });
    await waitForCart();

    expect(
      await screen.findByText('Order awaiting confirmation'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Review in chat' }),
    ).toHaveAttribute('href', '/chat');
    expect(
      screen.getByRole('link', { name: 'Order details' }),
    ).toHaveAttribute('href', `/orders/${pendingOrderFixture.orderId}`);
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });

  it('keeps the cart usable when the pending-order read fails', async () => {
    renderCart({ pending: () => textResponse('order service down', 503) });
    await waitForCart();

    expect(screen.getByText('Chicken Biryani')).toBeInTheDocument();
    expect(
      screen.queryByText('Order awaiting confirmation'),
    ).toBeNull();
  });

  it('shows an empty state without inventing a total', async () => {
    renderCart({ cart: () => okCart(emptyCartFixture) });

    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cart totals')).toBeNull();
  });

  it('renders an item name as text, never as HTML', async () => {
    const malicious: CartData = {
      ...cartFixture,
      lines: [
        {
          menuItemId: 'borhani',
          name: '<script>alert(1)</script>',
          quantity: 1,
          unitPriceCents: 8_000,
          lineTotalCents: 8_000,
          available: true,
        },
      ],
      itemCount: 1,
      subtotalCents: 8_000,
      totalCents: 8_000,
    };
    const { container } = renderCart({ cart: () => okCart(malicious) });

    expect(
      await screen.findByText('<script>alert(1)</script>'),
    ).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('never exposes a confirmation identifier or action', async () => {
    renderCart({ pending: () => okPending(pendingOrderFixture) });
    await waitForCart();
    await screen.findByText('Order awaiting confirmation');

    expect(document.body.textContent ?? '').not.toMatch(/conf_/);
    expect(
      screen.queryByRole('button', { name: /confirm|place order/i }),
    ).toBeNull();
  });
});
