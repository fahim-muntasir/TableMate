'use client';

import { MESSAGE_MAX_LENGTH } from '@tablemate/contracts';
import type { KeyboardEvent, Ref } from 'react';

export function ChatComposer({
  draft,
  onChange,
  onSend,
  canSend,
  busy,
  textareaRef,
}: {
  readonly draft: string;
  readonly onChange: (value: string) => void;
  readonly onSend: () => void;
  readonly canSend: boolean;
  readonly busy: boolean;
  readonly textareaRef?: Ref<HTMLTextAreaElement> | undefined;
}) {
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();
    if (canSend) {
      onSend();
    }
  }

  return (
    <form
      aria-label="Send a message"
      className="sticky bottom-0 border-t border-line bg-cream/95 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) {
          onSend();
        }
      }}
    >
      <div className="flex items-end gap-2">
        <label htmlFor="chat-message" className="sr-only">
          Message
        </label>
        <textarea
          ref={textareaRef}
          id="chat-message"
          name="message"
          rows={1}
          value={draft}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={MESSAGE_MAX_LENGTH}
          disabled={busy}
          placeholder="Ask about the menu..."
          className="max-h-40 min-h-11 flex-1 resize-y rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink placeholder:text-ink-soft/70 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="h-11 shrink-0 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
        >
          Send
        </button>
      </div>
      <p className="mt-1.5 text-xs text-ink-soft">
        Press Enter to send, Shift+Enter for a new line.
      </p>
    </form>
  );
}
