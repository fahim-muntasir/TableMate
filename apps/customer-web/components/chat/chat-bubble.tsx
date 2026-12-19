import type { ChatMessage } from '../../lib/chat/use-chat';
import {
  ChatPresentation,
  type ChatPresentationActions,
} from './chat-presentation';

/**
 * One conversation bubble. Message text and backend-authored blocks are
 * rendered as React text only; they are never interpreted as HTML.
 */
export function ChatBubble({
  message,
  onSuggestedReply,
  onAddToCart,
  addingItemId,
  suggestionsDisabled,
}: {
  readonly message: ChatMessage;
} & Pick<
  ChatPresentationActions,
  'onSuggestedReply' | 'onAddToCart' | 'addingItemId' | 'suggestionsDisabled'
>) {
  const isUser = message.role === 'user';
  const hasBlocks =
    !isUser && message.blocks !== undefined && message.blocks.length > 0;

  return (
    <div className={isUser ? 'flex justify-end' : 'flex justify-start'}>
      <div
        data-role={message.role}
        className={
          isUser
            ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-4 py-2.5 text-white'
            : hasBlocks
              ? 'w-full max-w-[95%] rounded-2xl rounded-bl-sm border border-line bg-white px-4 py-2.5 text-ink'
              : 'max-w-[85%] rounded-2xl rounded-bl-sm border border-line bg-white px-4 py-2.5 text-ink'
        }
      >
        <p
          className={
            isUser
              ? 'text-[0.65rem] font-semibold uppercase tracking-wide text-white/80'
              : 'text-[0.65rem] font-semibold uppercase tracking-wide text-ink-soft'
          }
        >
          {isUser ? 'You' : 'Waiter'}
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
          {message.text}
        </p>
        {hasBlocks ? (
          <ChatPresentation
            blocks={message.blocks ?? []}
            onSuggestedReply={onSuggestedReply}
            onAddToCart={onAddToCart}
            addingItemId={addingItemId}
            suggestionsDisabled={suggestionsDisabled}
          />
        ) : null}
      </div>
    </div>
  );
}
