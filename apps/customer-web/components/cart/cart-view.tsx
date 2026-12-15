'use client';

import type { CartApi } from '../../lib/cart/cart-api';
import { useCart } from '../../lib/cart/use-cart';
import type { OrderApi } from '../../lib/orders/order-api';
import { PendingOrderNotice } from '../order/pending-order-notice';
import { StoreHeader } from '../store-header';
import { CartLine } from './cart-line';
import { CartSummary } from './cart-summary';

function EmptyCart() {
  return (
    <section
      aria-labelledby="empty-cart-heading"
      className="mt-8 rounded-xl border border-dashed border-line bg-parchment/60 px-5 py-10 text-center"
    >
      <h2
        id="empty-cart-heading"
        className="font-serif text-xl font-semibold text-ink"
      >
        Your cart is empty
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        Ask the waiter to add dishes, then return here to review quantities and
        the restaurant&apos;s total.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <a
          href="/chat"
          className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
        >
          Chat with the waiter
        </a>
        <a
          href="/"
          className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
        >
          Browse the menu
        </a>
      </div>
    </section>
  );
}

function NoSession() {
  return (
    <section
      aria-labelledby="cart-session-heading"
      className="mt-8 rounded-xl border border-dashed border-line bg-parchment/60 px-5 py-10 text-center"
    >
      <h2
        id="cart-session-heading"
        className="font-serif text-xl font-semibold text-ink"
      >
        Start a chat to use your cart
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        Your cart belongs to your guest chat session. Open the chat first, then
        come back here to review it.
      </p>
      <a
        href="/chat"
        className="mt-4 inline-block rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
      >
        Chat with the waiter
      </a>
    </section>
  );
}

export function CartView({
  api,
  orderApi,
}: {
  readonly api?: CartApi;
  readonly orderApi?: OrderApi;
} = {}) {
  const cart = useCart({
    ...(api === undefined ? {} : { api }),
    ...(orderApi === undefined ? {} : { orderApi }),
  });

  const controlsBusy = cart.mutatingItemId !== null || cart.isRefreshing;

  return (
    <div className="flex min-h-dvh flex-col">
      <StoreHeader title="Your cart" showCart={false} />

      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 pb-10">
        {cart.status === 'loading' && cart.cart === null ? (
          <p role="status" className="py-10 text-center text-sm text-ink-soft">
            Loading your cart...
          </p>
        ) : null}

        {cart.status === 'no-session' ? <NoSession /> : null}

        {cart.status === 'error' && cart.cart === null ? (
          <section
            aria-labelledby="cart-error-heading"
            className="mt-8 rounded-xl border border-unavailable/40 bg-unavailable/5 px-5 py-8"
          >
            <h2
              id="cart-error-heading"
              className="font-serif text-xl font-semibold text-ink"
            >
              Your cart is unavailable
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              {cart.error}
            </p>
            <button
              type="button"
              onClick={() => void cart.retry()}
              className="mt-4 rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
            >
              Try again
            </button>
          </section>
        ) : null}

        {cart.cart !== null && cart.status !== 'no-session' ? (
          <>
            {cart.error !== null ? (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-unavailable/40 bg-unavailable/5 px-3 py-2 text-sm text-unavailable"
              >
                <p>{cart.error}</p>
                <button
                  type="button"
                  onClick={() => void cart.reload()}
                  className="rounded-md border border-unavailable/40 bg-white px-3 py-1.5 text-xs font-semibold text-unavailable hover:bg-unavailable/10"
                >
                  Refresh cart
                </button>
              </div>
            ) : null}

            {cart.isRefreshing && cart.cart.lines.length > 0 ? (
              <p role="status" className="mt-3 text-xs text-ink-soft">
                Refreshing cart...
              </p>
            ) : null}

            {cart.pendingOrder !== null ? (
              <PendingOrderNotice order={cart.pendingOrder} />
            ) : null}

            {cart.cart.lines.length === 0 ? (
              <EmptyCart />
            ) : (
              <>
                <ul className="mt-6 divide-y divide-line rounded-xl border border-line bg-white">
                  {cart.cart.lines.map((line) => (
                    <CartLine
                      key={line.menuItemId}
                      line={line}
                      busy={controlsBusy}
                      onChangeQuantity={(quantity) =>
                        void cart.changeQuantity(line.menuItemId, quantity)
                      }
                      onRemove={() => void cart.removeItem(line.menuItemId)}
                    />
                  ))}
                </ul>

                <CartSummary cart={cart.cart} />

                <p className="mt-3 text-xs leading-relaxed text-ink-soft">
                  Prices, availability, and totals come from the restaurant.
                  Ask the waiter to place the order when you are ready.
                </p>

                <a
                  href="/chat"
                  className="mt-4 inline-block rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
                >
                  Review your order in chat
                </a>
              </>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
