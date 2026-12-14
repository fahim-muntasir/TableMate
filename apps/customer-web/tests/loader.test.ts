import { describe, expect, it, vi } from 'vitest';
import { WebApiError, type ApiClient } from '../lib/api/client';
import { loadLandingData } from '../lib/api/load';
import { menuFixture, restaurantFixture } from './fixtures';

function client(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getRestaurant: vi.fn(async () => restaurantFixture),
    getMenu: vi.fn(async () => menuFixture),
    ...overrides,
  };
}

describe('loadLandingData', () => {
  it('loads the restaurant and menu together', async () => {
    const api = client();

    await expect(loadLandingData(api)).resolves.toEqual({
      ok: true,
      restaurant: restaurantFixture,
      menu: menuFixture,
    });
    expect(api.getRestaurant).toHaveBeenCalledTimes(1);
    expect(api.getMenu).toHaveBeenCalledTimes(1);
  });

  it('maps a safe API failure to a result', async () => {
    const api = client({
      getMenu: vi.fn(async () => {
        throw new WebApiError('The menu is resting.', true);
      }),
    });

    await expect(loadLandingData(api)).resolves.toEqual({
      ok: false,
      message: 'The menu is resting.',
      retryable: true,
    });
  });

  it('does not swallow unexpected failures', async () => {
    const api = client({
      getRestaurant: vi.fn(async () => {
        throw new TypeError('unexpected');
      }),
    });

    await expect(loadLandingData(api)).rejects.toBeInstanceOf(TypeError);
  });
});
