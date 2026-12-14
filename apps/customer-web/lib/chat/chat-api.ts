import {
  apiEnvelopeSchema,
  apiErrorEnvelopeSchema,
  messageHistoryDataSchema,
  messageReplyDataSchema,
  sendMessageBodySchema,
  sessionStateDataSchema,
  type ApiEnvelope,
  type ConversationMessage,
  type SessionStateData,
} from '@tablemate/contracts';
import { WebApiError } from '../web-api-error';

/**
 * A chat turn may call the model and several tools before it answers, so the
 * browser waits longer than the menu client does.
 */
const DEFAULT_TIMEOUT_MS = 45_000;

const SESSION_EXPIRED_MESSAGE =
  'Your guest session has expired. Please reload the page to continue.';
const START_ERROR_MESSAGE =
  'We could not start your chat right now. Please try again.';
const HISTORY_ERROR_MESSAGE =
  'We could not load your conversation right now. Please try again.';
const SEND_ERROR_MESSAGE =
  'We could not send your message right now. Please try again.';
const RESET_ERROR_MESSAGE =
  'We could not start a new conversation right now. Please try again.';

/** Local validation reuses the backend bound so the UI never blocks a valid turn. */
export const CHAT_INVALID_MESSAGE = 'Please enter a message before sending.';
export const CHAT_TOO_LONG_MESSAGE =
  'That message is too long. Please shorten it and try again.';

interface SafeParser<T> {
  safeParse(input: unknown):
    | { readonly success: true; readonly data: T }
    | { readonly success: false };
}

export interface ChatApi {
  /** Get-or-create the guest session. Never resets an existing conversation. */
  ensureSession(): Promise<SessionStateData>;
  loadHistory(): Promise<readonly ConversationMessage[]>;
  sendMessage(message: string): Promise<ConversationMessage>;
  /** Clears the guest conversation and cart, then allocates a fresh session. */
  resetSession(): Promise<SessionStateData>;
}

export interface ChatApiOptions {
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

function timeoutSignal(timeoutMs: number): AbortSignal | undefined {
  if (
    typeof AbortSignal === 'undefined' ||
    typeof AbortSignal.timeout !== 'function'
  ) {
    return undefined;
  }

  return AbortSignal.timeout(timeoutMs);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

interface ChatRequest {
  readonly method: 'GET' | 'POST';
  readonly body?: string;
}

/**
 * Browser-only HTTP adapter for the guest conversation endpoints. It uses
 * same-origin `/api` paths so the signed HttpOnly cookie travels with every
 * request, and it validates every response with the shared contracts.
 */
export function createChatApi(options: ChatApiOptions = {}): ChatApi {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<T>(
    path: string,
    request: ChatRequest,
    parser: SafeParser<ApiEnvelope<T>>,
    fallbackMessage: string,
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (request.body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    const init: RequestInit = {
      method: request.method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
    };
    if (request.body !== undefined) {
      init.body = request.body;
    }
    const signal = timeoutSignal(timeoutMs);
    if (signal !== undefined) {
      init.signal = signal;
    }

    let response: Response;
    try {
      response = await fetchImpl(path, init);
    } catch {
      throw new WebApiError(fallbackMessage, true);
    }

    const payload = await readJson(response);

    // A mid-session 401 means the cookie expired or was replaced. The backend
    // message is accurate but not actionable, so show a fixed recovery hint.
    if (response.status === 401) {
      throw new WebApiError(SESSION_EXPIRED_MESSAGE, false);
    }

    if (!response.ok) {
      const errorEnvelope = apiErrorEnvelopeSchema.safeParse(payload);
      if (errorEnvelope.success) {
        throw new WebApiError(
          errorEnvelope.data.error.message,
          errorEnvelope.data.error.retryable,
        );
      }

      throw new WebApiError(
        fallbackMessage,
        response.status >= 500 || response.status === 429,
      );
    }

    const parsed = parser.safeParse(payload);
    if (!parsed.success) {
      throw new WebApiError(fallbackMessage, true);
    }

    if (!parsed.data.ok) {
      throw new WebApiError(
        parsed.data.error.message,
        parsed.data.error.retryable,
      );
    }

    return parsed.data.data;
  }

  return {
    async ensureSession() {
      return request(
        '/api/v1/sessions',
        { method: 'POST', body: '{}' },
        apiEnvelopeSchema(sessionStateDataSchema),
        START_ERROR_MESSAGE,
      );
    },

    async loadHistory() {
      const data = await request(
        '/api/v1/messages',
        { method: 'GET' },
        apiEnvelopeSchema(messageHistoryDataSchema),
        HISTORY_ERROR_MESSAGE,
      );

      return data.messages;
    },

    async sendMessage(message: string) {
      const body = sendMessageBodySchema.safeParse({ message });
      if (!body.success) {
        throw new WebApiError(
          message.trim().length === 0
            ? CHAT_INVALID_MESSAGE
            : CHAT_TOO_LONG_MESSAGE,
          false,
        );
      }

      const data = await request(
        '/api/v1/messages',
        { method: 'POST', body: JSON.stringify({ message: body.data.message }) },
        apiEnvelopeSchema(messageReplyDataSchema),
        SEND_ERROR_MESSAGE,
      );

      // The shared reply schema permits both roles; the UI only accepts an
      // assistant reply and never re-renders a mirrored customer turn.
      if (data.message.role !== 'assistant') {
        throw new WebApiError(SEND_ERROR_MESSAGE, true);
      }

      return data.message;
    },

    async resetSession() {
      return request(
        '/api/v1/session/reset',
        { method: 'POST', body: '{}' },
        apiEnvelopeSchema(sessionStateDataSchema),
        RESET_ERROR_MESSAGE,
      );
    },
  };
}
