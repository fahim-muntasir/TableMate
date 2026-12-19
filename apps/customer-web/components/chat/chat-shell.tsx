'use client';

import { useEffect, useRef, useState } from 'react';
import type { CartApi } from '../../lib/cart/cart-api';
import { useAddToCart } from '../../lib/cart/use-add-to-cart';
import type { ChatApi } from '../../lib/chat/chat-api';
import { useChat } from '../../lib/chat/use-chat';
import type { OrderApi } from '../../lib/orders/order-api';
import { useOrderStatus } from '../../lib/orders/use-order-status';
import { OrderPanel } from '../order/order-panel';
import { ChatComposer } from './chat-composer';
import { ChatHeader } from './chat-header';
import { ChatResetDialog } from './chat-reset-dialog';
import { ChatTranscript } from './chat-transcript';

function isDecisionReply(value: string): boolean {
  return /^(yes|y|no|n)$/.test(value.trim().toLowerCase());
}

export function ChatShell({
  api,
  orderApi,
  cartApi,
}: {
  readonly api?: ChatApi;
  readonly orderApi?: OrderApi;
  readonly cartApi?: CartApi;
} = {}) {
  const chat = useChat(api === undefined ? {} : { api });
  const order = useOrderStatus(
    orderApi === undefined ? {} : { api: orderApi },
  );
  const addToCart = useAddToCart(
    cartApi === undefined ? {} : { api: cartApi },
  );
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const showEmptyState =
    chat.status === 'ready' && chat.messages.length === 0 && !chat.isSending;

  // Bootstrap the backend pending order once the conversation is ready. The
  // panel is driven only by this endpoint, never by assistant text.
  useEffect(() => {
    if (chat.status === 'ready') {
      void order.refresh();
    }
  }, [chat.status, order.refresh]);

  async function handleSend(): Promise<void> {
    addToCart.dismissFeedback();

    // Capture the pending public order ID before a yes/no turn so the resolved
    // order can still be read after /orders/pending returns null.
    if (isDecisionReply(chat.draft)) {
      await order.refresh();
    }

    const attempted = await chat.send();
    if (attempted) {
      await order.refresh();
    }
  }

  function handleSuggestion(value: string): void {
    // Suggestions only fill and focus the composer; the customer decides
    // whether and when to send, including for yes/no choices.
    chat.setDraft(value);
    composerRef.current?.focus();
  }

  async function confirmNewChat(): Promise<void> {
    setConfirmingReset(false);
    addToCart.dismissFeedback();
    const reset = await chat.startNewChat();
    if (reset) {
      order.reset();
      await order.refresh();
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <ChatHeader
        onNewChat={() => setConfirmingReset(true)}
        newChatDisabled={chat.busy}
      />

      <main
        id="main"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4"
      >
        {chat.error !== null ? (
          <div
            role="alert"
            className="mt-3 rounded-md border border-unavailable/40 bg-unavailable/5 px-3 py-2 text-sm text-unavailable"
          >
            <p>{chat.error}</p>
            <div className="mt-2">
              {chat.status === 'error' ? (
                <button
                  type="button"
                  onClick={() => void chat.retry()}
                  className="rounded-md border border-unavailable/40 bg-white px-3 py-1.5 text-xs font-semibold text-unavailable hover:bg-unavailable/10"
                >
                  Try again
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void chat.reload()}
                  className="rounded-md border border-unavailable/40 bg-white px-3 py-1.5 text-xs font-semibold text-unavailable hover:bg-unavailable/10"
                >
                  Reload conversation
                </button>
              )}
            </div>
          </div>
        ) : null}

        <ChatTranscript
          messages={chat.messages}
          isSending={chat.isSending}
          isLoading={chat.status === 'loading'}
          showEmptyState={showEmptyState}
          busy={chat.busy}
          onSuggestion={handleSuggestion}
          onAddToCart={(menuItemId) => void addToCart.addItem(menuItemId)}
          addingItemId={addToCart.addingItemId}
        />

        {addToCart.feedback !== null ? (
          <div
            role={addToCart.feedback.tone === 'error' ? 'alert' : 'status'}
            className={
              addToCart.feedback.tone === 'error'
                ? 'mb-3 flex items-center justify-between gap-3 rounded-md border border-unavailable/40 bg-unavailable/5 px-3 py-2 text-sm text-unavailable'
                : 'mb-3 flex items-center justify-between gap-3 rounded-md border border-available/30 bg-available/5 px-3 py-2 text-sm text-available'
            }
          >
            <p>
              {addToCart.feedback.message}
              {addToCart.feedback.tone === 'success' ? (
                <>
                  {' '}
                  <a
                    href="/cart"
                    className="font-semibold text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
                  >
                    View cart
                  </a>
                </>
              ) : null}
            </p>
            <button
              type="button"
              onClick={addToCart.dismissFeedback}
              className="shrink-0 text-xs font-semibold underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {order.hasContext ? (
          <OrderPanel
            pending={order.pending}
            order={order.order}
            error={order.error}
            isRefreshing={order.isRefreshing}
            disabled={chat.busy || order.isRefreshing}
            onRefresh={() => void order.refresh()}
            onUseDecision={chat.setDraft}
          />
        ) : null}

        {confirmingReset ? (
          <ChatResetDialog
            onConfirm={() => void confirmNewChat()}
            onCancel={() => setConfirmingReset(false)}
            busy={chat.isResetting || chat.isSending}
          />
        ) : null}

        <ChatComposer
          draft={chat.draft}
          onChange={chat.setDraft}
          onSend={() => void handleSend()}
          canSend={chat.canSend}
          busy={chat.busy}
          textareaRef={composerRef}
        />
      </main>
    </div>
  );
}
