import type { ChatMessage } from '../../lib/chat/use-chat';

/**
 * One conversation bubble. Message text is rendered as React text only; it is
 * never interpreted as Markdown or HTML.
 */
export function ChatBubble({
  message,
}: {
  readonly message: ChatMessage;
}) {
  const isUser = message.role === 'user';

  return (
    <div className={isUser ? 'flex justify-end' : 'flex justify-start'}>
      <div
        data-role={message.role}
        className={
          isUser
            ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-4 py-2.5 text-white'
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
      </div>
    </div>
  );
}
