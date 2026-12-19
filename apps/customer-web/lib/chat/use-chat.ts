import {
  MESSAGE_MAX_LENGTH,
  type ConversationMessage,
  type PresentationBlock,
} from '@tablemate/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WebApiError } from '../web-api-error';
import {
  CHAT_INVALID_MESSAGE,
  CHAT_TOO_LONG_MESSAGE,
  createChatApi,
  type ChatApi,
} from './chat-api';

export interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly blocks?: readonly PresentationBlock[];
}

export type ChatStatus = 'loading' | 'ready' | 'error';

export interface UseChatOptions {
  /** Injectable for tests; the page uses the default browser adapter. */
  readonly api?: ChatApi;
}

export interface ChatController {
  readonly status: ChatStatus;
  readonly messages: readonly ChatMessage[];
  readonly draft: string;
  readonly error: string | null;
  readonly isSending: boolean;
  readonly isResetting: boolean;
  readonly canSend: boolean;
  readonly busy: boolean;
  setDraft(value: string): void;
  /** Resolves true when a turn was attempted, even if it failed. */
  send(): Promise<boolean>;
  reload(): Promise<void>;
  retry(): Promise<void>;
  /** Resolves true only when the reset succeeded. */
  startNewChat(): Promise<boolean>;
}

const NO_HISTORY_MESSAGE =
  'We could not load your conversation right now. Please try again.';
const SEND_FALLBACK_MESSAGE =
  'We could not send your message right now. Please try again.';
const RESET_FALLBACK_MESSAGE =
  'We could not start a new conversation right now. Please try again.';

function customerMessage(error: unknown, fallback: string): string {
  return error instanceof WebApiError ? error.customerMessage : fallback;
}

/**
 * Owns the chat view state. The backend owns the conversation, cart, orders,
 * and agent behavior; this hook only mirrors the latest known transcript and
 * forwards one turn at a time.
 */
export function useChat(options: UseChatOptions = {}): ChatController {
  const api = useMemo(
    () => options.api ?? createChatApi(),
    [options.api],
  );

  const [status, setStatus] = useState<ChatStatus>('loading');
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const sendingRef = useRef(false);
  const resettingRef = useRef(false);
  const mountedRef = useRef(true);
  const messageIdRef = useRef(0);

  const nextMessageId = useCallback((): string => {
    const id = `msg-${messageIdRef.current}`;
    messageIdRef.current += 1;
    return id;
  }, []);

  const toChatMessages = useCallback(
    (history: readonly ConversationMessage[]): ChatMessage[] =>
      history.map((message) => ({
        id: nextMessageId(),
        role: message.role,
        text: message.text,
        ...(message.blocks === undefined ? {} : { blocks: message.blocks }),
      })),
    [nextMessageId],
  );

  const bootstrap = useCallback(async () => {
    setStatus('loading');
    setError(null);

    try {
      // POST /sessions is get-or-create: it resumes the guest's existing
      // conversation and re-issues the signed cookie. It never resets.
      await api.ensureSession();
      const history = await api.loadHistory();
      if (!mountedRef.current) {
        return;
      }

      setMessages(toChatMessages(history));
      setStatus('ready');
    } catch (caught) {
      if (!mountedRef.current) {
        return;
      }

      setError(customerMessage(caught, NO_HISTORY_MESSAGE));
      setStatus('error');
    }
  }, [api, toChatMessages]);

  useEffect(() => {
    mountedRef.current = true;
    void bootstrap();

    return () => {
      mountedRef.current = false;
    };
  }, [bootstrap]);

  const send = useCallback(async (): Promise<boolean> => {
    if (sendingRef.current || resettingRef.current) {
      return false;
    }

    if (status !== 'ready') {
      return false;
    }

    const text = draft.trim();
    if (text.length === 0) {
      setError(CHAT_INVALID_MESSAGE);
      return false;
    }
    if (text.length > MESSAGE_MAX_LENGTH) {
      setError(CHAT_TOO_LONG_MESSAGE);
      return false;
    }

    // Set synchronously so two submits in the same tick still send once.
    sendingRef.current = true;
    setIsSending(true);
    setError(null);

    const pending: ChatMessage = {
      id: nextMessageId(),
      role: 'user',
      text,
    };
    setMessages((current) => [...current, pending]);
    setDraft('');

    try {
      const reply = await api.sendMessage(text);
      if (!mountedRef.current) {
        return true;
      }

      setMessages((current) => [
        ...current,
        {
          id: nextMessageId(),
          role: 'assistant',
          text: reply.text,
          ...(reply.blocks === undefined ? {} : { blocks: reply.blocks }),
        },
      ]);
    } catch (caught) {
      if (!mountedRef.current) {
        return true;
      }

      // The backend may or may not have processed the turn. Do not retry
      // automatically; restore the draft and let the customer reload history.
      setMessages((current) => current.filter((m) => m.id !== pending.id));
      setDraft(text);
      setError(customerMessage(caught, SEND_FALLBACK_MESSAGE));
    } finally {
      sendingRef.current = false;
      if (mountedRef.current) {
        setIsSending(false);
      }
    }

    return true;
  }, [api, draft, nextMessageId, status]);

  const reload = useCallback(async () => {
    if (sendingRef.current || resettingRef.current) {
      return;
    }

    setError(null);

    try {
      const history = await api.loadHistory();
      if (!mountedRef.current) {
        return;
      }

      setMessages(toChatMessages(history));
      setStatus('ready');
    } catch (caught) {
      if (!mountedRef.current) {
        return;
      }

      setError(customerMessage(caught, NO_HISTORY_MESSAGE));
    }
  }, [api, toChatMessages]);

  const startNewChat = useCallback(async (): Promise<boolean> => {
    if (sendingRef.current || resettingRef.current) {
      return false;
    }

    resettingRef.current = true;
    setIsResetting(true);
    setError(null);

    try {
      await api.resetSession();
      if (!mountedRef.current) {
        return true;
      }

      setMessages([]);
      setDraft('');
      setStatus('ready');
      return true;
    } catch (caught) {
      if (!mountedRef.current) {
        return false;
      }

      // Keep the visible transcript; the reset did not happen.
      setError(customerMessage(caught, RESET_FALLBACK_MESSAGE));
      return false;
    } finally {
      resettingRef.current = false;
      if (mountedRef.current) {
        setIsResetting(false);
      }
    }
  }, [api]);

  const canSend =
    status === 'ready' &&
    !isSending &&
    !isResetting &&
    draft.trim().length > 0;
  const busy = status !== 'ready' || isSending || isResetting;

  return {
    status,
    messages,
    draft,
    error,
    isSending,
    isResetting,
    canSend,
    busy,
    setDraft,
    send,
    reload,
    retry: bootstrap,
    startNewChat,
  };
}
