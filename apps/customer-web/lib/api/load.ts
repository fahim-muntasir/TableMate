import type { MenuListData, RestaurantData } from '@tablemate/contracts';
import { resolveApiBaseUrl } from './base-url';
import { WebApiError, createApiClient, type ApiClient } from './client';

export type LandingData =
  | {
      readonly ok: true;
      readonly restaurant: RestaurantData;
      readonly menu: MenuListData;
    }
  | {
      readonly ok: false;
      readonly message: string;
      readonly retryable: boolean;
    };

/**
 * Loads the landing page data in parallel. API failures become a safe result;
 * unexpected exceptions still reach the Next error boundary.
 */
export async function loadLandingData(client: ApiClient): Promise<LandingData> {
  try {
    const [restaurant, menu] = await Promise.all([
      client.getRestaurant(),
      client.getMenu(),
    ]);

    return { ok: true, restaurant, menu };
  } catch (error) {
    if (error instanceof WebApiError) {
      return {
        ok: false,
        message: error.customerMessage,
        retryable: error.retryable,
      };
    }

    throw error;
  }
}

/** Builds the server-side client lazily so tests never read the environment. */
export function createDefaultApiClient(): ApiClient {
  return createApiClient({ baseUrl: resolveApiBaseUrl() });
}
