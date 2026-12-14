'use client';

import { useState } from 'react';
import type { ChatApi } from '../../lib/chat/chat-api';
import { useChat } from '../../lib/chat/use-chat';
import { ChatComposer } from './chat-composer';
import { ChatHeader } from './chat-header';
import { ChatResetDialog } from './chat-reset-dialog';
import { ChatTranscript } from './chat-transcript';

export function ChatShell({ api }: { readonly api?: ChatApi } = {}) {
  const chat = useChat(api === undefined ? {} : { api });
  const [confirmingReset, setConfirmingReset] = useState(false);

  const showEmptyState =
    chat.status === 'ready' && chat.messages.length === 0 && !chat.isSending;

  async function confirmNewChat(): Promise<void> {
    setConfirmingReset(false);
    await chat.startNewChat();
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
          onSuggestion={chat.setDraft}
        />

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
          onSend={() => void chat.send()}
          canSend={chat.canSend}
          busy={chat.busy}
        />
      </main>
    </div>
  );
}
