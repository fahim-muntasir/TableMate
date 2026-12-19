'use client';

import type {
  CartSummaryBlock,
  FoodCardsBlock,
  FoodCardData,
  MenuCollectionBlock,
  OrderSummaryBlock,
  PresentationBlock,
  PresentationNoticeBlock,
  PresentationTextBlock,
  SuggestedRepliesBlock,
} from '@tablemate/contracts';
import { useState } from 'react';
import { formatDateTime } from '../../lib/format/datetime';
import { formatMoney } from '../../lib/format/money';
import { OrderStatusBadge } from '../order/order-status-badge';
import { OrderSummary } from '../order/order-summary';
import { FoodGrid } from './food-card';
import { FoodDetailDialog } from './food-detail-dialog';
import { FoodDetailPanel } from './food-detail-panel';

const NOTICE_TONES: Readonly<Record<PresentationNoticeBlock['tone'], string>> = {
  info: 'border-line bg-parchment/70 text-ink',
  success: 'border-available/30 bg-available/5 text-ink',
  warning: 'border-gold/40 bg-gold/10 text-ink',
};

export interface ChatPresentationActions {
  readonly onSuggestedReply?: ((message: string) => void) | undefined;
  readonly onAddToCart?: ((menuItemId: string) => void) | undefined;
  readonly addingItemId?: string | null | undefined;
  readonly suggestionsDisabled?: boolean | undefined;
}

function PresentationText({
  block,
}: {
  readonly block: PresentationTextBlock;
}) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
      {block.text}
    </p>
  );
}

function PresentationNotice({
  block,
}: {
  readonly block: PresentationNoticeBlock;
}) {
  return (
    <div
      role="note"
      className={`rounded-lg border px-3 py-2 text-sm leading-relaxed ${NOTICE_TONES[block.tone]}`}
    >
      {block.title !== undefined ? (
        <p className="font-semibold">{block.title}</p>
      ) : null}
      <p className="whitespace-pre-wrap break-words">{block.text}</p>
    </div>
  );
}

function CardCollection({
  block,
  onViewDetails,
  onAddToCart,
  addingItemId,
}: {
  readonly block: FoodCardsBlock | MenuCollectionBlock;
} & Pick<
  ChatPresentationActions,
  'onAddToCart' | 'addingItemId'
> & {
    readonly onViewDetails: (item: FoodCardData) => void;
  }) {
  return (
    <section aria-label={block.title}>
      <h4 className="mb-2 font-serif text-sm font-semibold text-ink">
        {block.title}
      </h4>
      <FoodGrid
        items={block.items}
        onViewDetails={onViewDetails}
        onAddToCart={onAddToCart}
        addingItemId={addingItemId}
      />
      {block.truncated ? (
        <p className="mt-2 text-xs text-ink-soft">
          Showing the first {block.items.length} dishes. Ask the waiter to narrow
          the list for more.
        </p>
      ) : null}
    </section>
  );
}

function CartSummaryInline({ block }: { readonly block: CartSummaryBlock }) {
  const { cart } = block;

  return (
    <section
      aria-label="Cart summary"
      className="rounded-xl border border-line bg-cream/60 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-serif text-sm font-semibold text-ink">Your cart</h4>
        <a
          href="/cart"
          className="text-xs font-semibold text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
        >
          View cart
        </a>
      </div>

      {cart.lines.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">Your cart is empty.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-white">
          {cart.lines.map((line) => (
            <li
              key={line.menuItemId}
              className="flex items-start justify-between gap-3 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-ink">
                  {line.name}
                </p>
                <p className="text-xs text-ink-soft">
                  {formatMoney(line.unitPriceCents)} each x {line.quantity}
                  {line.available ? null : ' - currently unavailable'}
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold text-ink">
                {formatMoney(line.lineTotalCents)}
              </p>
            </li>
          ))}
        </ul>
      )}

      <dl aria-label="Cart totals" className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between">
          <dt className="text-ink-soft">Items</dt>
          <dd className="text-ink">{cart.itemCount}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink-soft">Subtotal</dt>
          <dd className="text-ink">{formatMoney(cart.subtotalCents)}</dd>
        </div>
        <div className="flex justify-between border-t border-line pt-2 font-semibold">
          <dt>Total</dt>
          <dd>{formatMoney(cart.totalCents)}</dd>
        </div>
      </dl>
    </section>
  );
}

function OrderSummaryInline({ block }: { readonly block: OrderSummaryBlock }) {
  const { order } = block;

  return (
    <section
      aria-label="Order summary"
      className="rounded-xl border border-line bg-cream/60 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-serif text-sm font-semibold text-ink">
          Order summary
        </h4>
        <OrderStatusBadge status={order.status} />
      </div>
      <OrderSummary order={order} />
      {order.status === 'PENDING_CONFIRMATION' &&
      order.expiresAt !== null ? (
        <p className="mt-2 text-xs text-ink-soft">
          Confirm before {formatDateTime(order.expiresAt)}. Changing the cart
          before confirming can invalidate this review.
        </p>
      ) : null}
      <a
        href={`/orders/${order.orderId}`}
        className="mt-2 inline-block text-xs font-semibold text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
      >
        View order details
      </a>
    </section>
  );
}

function SuggestedReplies({
  block,
  onSuggestedReply,
  disabled,
}: {
  readonly block: SuggestedRepliesBlock;
  readonly onSuggestedReply?: ((message: string) => void) | undefined;
  readonly disabled: boolean;
}) {
  if (onSuggestedReply === undefined) {
    return null;
  }

  return (
    <div role="group" aria-label="Suggested replies" className="flex flex-wrap gap-2">
      {block.choices.map((choice, index) => (
        <button
          key={`${choice.message}-${index}`}
          type="button"
          onClick={() => onSuggestedReply(choice.message)}
          disabled={disabled}
          className="rounded-full border border-brand/40 bg-white px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Renders backend-authored presentation blocks inside an assistant bubble.
 * Every value is validated by the shared contracts before it reaches this
 * component and is rendered as React text, never as HTML.
 */
export function ChatPresentation({
  blocks,
  onSuggestedReply,
  onAddToCart,
  addingItemId,
  suggestionsDisabled = false,
}: {
  readonly blocks: readonly PresentationBlock[];
} & ChatPresentationActions) {
  const [detailItem, setDetailItem] = useState<FoodCardData | null>(null);

  return (
    <div className="mt-2 space-y-2.5">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'text':
            return <PresentationText key={index} block={block} />;
          case 'notice':
            return <PresentationNotice key={index} block={block} />;
          case 'food_cards':
          case 'menu_collection':
            return (
              <CardCollection
                key={index}
                block={block}
                onViewDetails={setDetailItem}
                onAddToCart={onAddToCart}
                addingItemId={addingItemId}
              />
            );
          case 'food_detail':
            return (
              <FoodDetailPanel
                key={index}
                item={block.item}
                onAddToCart={onAddToCart}
                addingItemId={addingItemId}
              />
            );
          case 'suggested_replies':
            return (
              <SuggestedReplies
                key={index}
                block={block}
                onSuggestedReply={onSuggestedReply}
                disabled={suggestionsDisabled}
              />
            );
          case 'cart_summary':
            return <CartSummaryInline key={index} block={block} />;
          case 'order_summary':
            return <OrderSummaryInline key={index} block={block} />;
          default:
            return null;
        }
      })}

      {detailItem !== null ? (
        <FoodDetailDialog
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onAddToCart={onAddToCart}
          addingItemId={addingItemId}
        />
      ) : null}
    </div>
  );
}
