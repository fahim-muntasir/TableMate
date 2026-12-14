import {
  apiEnvelopeSchema,
  apiErrorEnvelopeSchema,
  menuListDataSchema,
  restaurantDataSchema,
  type ApiEnvelope,
  type MenuListData,
  type RestaurantData,
} from '@tablemate/contracts';

const DEFAULT_TIMEOUT_MS = 5_000;

const MENU_ERROR_MESSAGE =
  'We could not load the menu right now. Please try again.';
const RESTAURANT_ERROR_MESSAGE =
  'We could not load the restaurant details right now. Please try again.';

/** A safe, customer-readable API failure. Never carries the raw payload. */
export class WebApiError extends Error {
  readonly customerMessage: string;
  readonly retryable: boolean;

  constructor(customerMessage: string, retryable: boolean) {
    super(customerMessage);
    this.name = 'WebApiError';
    this.customerMessage = customerMessage;
    this.retryable = retryable;
  }
}

/**
 * Structural view of a Zod schema so this module needs no direct Zod import.
 * The API client validates every response with the shared contracts.
 */
interface SafeParser<T> {
  safeParse(input: unknown):
    | { readonly success: true; readonly data: T }
    | { readonly success: false };
}

export interface ApiClient {
  getRestaurant(): Promise<RestaurantData>;
  getMenu(): Promise<MenuListData>;
}

export interface ApiClientOptions {
  readonly baseUrl: string;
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

export function createApiClient(options: ApiClientOptions): ApiClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  async function request(
    path: string,
    fallbackMessage: string,
  ): Promise<Response> {
    const init: RequestInit = {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
    };
    const signal = timeoutSignal(timeoutMs);
    if (signal !== undefined) {
      init.signal = signal;
    }

    try {
      return await fetchImpl(`${baseUrl}${path}`, init);
    } catch {
      throw new WebApiError(fallbackMessage, true);
    }
  }

  async function getData<T>(
    path: string,
    parser: SafeParser<ApiEnvelope<T>>,
    fallbackMessage: string,
  ): Promise<T> {
    const response = await request(path, fallbackMessage);
    const payload = await readJson(response);

    if (!response.ok) {
      // Prefer the API's own safe message; otherwise use a fixed message.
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
    async getRestaurant() {
      return getData(
        '/api/v1/restaurant',
        apiEnvelopeSchema(restaurantDataSchema),
        RESTAURANT_ERROR_MESSAGE,
      );
    },
    async getMenu() {
      return getData(
        '/api/v1/menu',
        apiEnvelopeSchema(menuListDataSchema),
        MENU_ERROR_MESSAGE,
      );
    },
  };
}
