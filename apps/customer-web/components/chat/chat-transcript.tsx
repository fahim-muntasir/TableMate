import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../../lib/chat/use-chat';
import { ChatBubble } from './chat-bubble';

export function ChatTranscript({
  messages,
  isSending,
  isLoading,
  showEmptyState,
  busy,
  onSuggestion,
  onAddToCart,
  addingItemId,
}: {
  readonly messages: readonly ChatMessage[];
  readonly isSending: boolean;
  readonly isLoading: boolean;
  readonly showEmptyState: boolean;
  readonly busy: boolean;
  readonly onSuggestion: (suggestion: string) => void;
  readonly onAddToCart?: ((menuItemId: string) => void) | undefined;
  readonly addingItemId?: string | null | undefined;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = endRef.current;
    if (node !== null && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'end' });
    }
  }, [messages.length, isSending]);

  return (
    <div
      role="log"
      aria-label="Conversation"
      aria-live="polite"
      className="flex-1 py-4"
    >
      {isLoading ? (
        <p role="status" className="py-8 text-center text-sm text-ink-soft">
          Loading conversation...
        </p>
      ) : null}

      {showEmptyState ? (
        <section
          aria-labelledby="empty-chat-heading"
          className="mx-auto max-w-md rounded-xl border border-dashed border-line bg-parchment/60 px-5 py-8 text-center"
        >
          <h2
            id="empty-chat-heading"
            className="font-serif text-xl font-semibold text-ink"
          >
            Start a conversation
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Ask the waiter about the menu, allergies, or what to order. You are
            always in control of the final order.
          </p>
          <ul className="mt-4 flex flex-col gap-2">
            {[
              'What do you recommend?',
              'Show me vegetarian dishes.',
              'What is good for two people?',
            ].map((suggestion) => (
              <li key={suggestion}>
                <button
                  type="button"
                  onClick={() => onSuggestion(suggestion)}
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-left text-sm font-medium text-ink hover:border-brand hover:text-brand"
                >
                  {suggestion}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="space-y-3">
        {messages.map((message) => (
          <ChatBubble
            key={message.id}
            message={message}
            onSuggestedReply={onSuggestion}
            onAddToCart={onAddToCart}
            addingItemId={addingItemId}
            suggestionsDisabled={busy}
          />
        ))}
      </div>

      {isSending ? (
        <p role="status" className="mt-3 text-sm italic text-ink-soft">
          Waiter is typing...
        </p>
      ) : null}

      <div ref={endRef} />
    </div>
  );
}
