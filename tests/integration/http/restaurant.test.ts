import {
  apiErrorEnvelopeSchema,
  restaurantDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseError } from '../../../src/db/errors.js';
import {
  createRestaurantService,
  type RestaurantService,
} from '../../../src/services/restaurant.service.js';
import { createInMemoryRestaurantRepository } from '../../helpers/in-memory-knowledge-repositories.js';
import {
  createTestHttpApp,
  TEST_RESTAURANT_ID,
  TEST_RESTAURANT_PROFILE,
  type TestHttpApp,
} from '../../helpers/http-app.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function restaurantReader(
  repository: ReturnType<typeof createInMemoryRestaurantRepository>,
): Pick<RestaurantService, 'getProfile'> {
  const service = createRestaurantService({ repository });
  return { getProfile: (restaurantId) => service.getProfile(restaurantId) };
}

describe('GET /api/v1/restaurant', () => {
  it('returns the trusted restaurant profile', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });

    expect(response.statusCode).toBe(200);
    const body = successEnvelopeSchema(restaurantDataSchema).parse(response.json());

    expect(body.data).toMatchObject({
      id: TEST_RESTAURANT_ID,
      name: TEST_RESTAURANT_PROFILE.name,
      city: 'Dhaka',
      country: 'Bangladesh',
      timezone: 'Asia/Dhaka',
      email: 'hello@tablematebistro.example',
    });
    expect(body.data.openingHours).toEqual(
      TEST_RESTAURANT_PROFILE.openingHours,
    );
  });

  it('does not leak persistence identifiers or timestamps', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });
    const data = response.json().data as Record<string, unknown>;

    expect(data.id).toBe(TEST_RESTAURANT_ID);
    expect(data).not.toHaveProperty('restaurantId');
    expect(data).not.toHaveProperty('createdAt');
    expect(data).not.toHaveProperty('updatedAt');
    expect(data.id).not.toBe(`profile_${TEST_RESTAURANT_ID}`);
  });

  it('returns not found when the configured restaurant does not exist', async () => {
    httpApp = await createTestHttpApp({ seedRestaurant: false });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });

    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'RESTAURANT_NOT_FOUND', retryable: false },
    });
  });

  it('returns not found when the profile row is missing', async () => {
    const repository = createInMemoryRestaurantRepository();
    repository.seedRestaurantRow(TEST_RESTAURANT_ID);

    httpApp = await createTestHttpApp({
      restaurantReader: restaurantReader(repository),
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });

    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'RESTAURANT_PROFILE_NOT_FOUND' },
    });
  });

  it('maps a database failure to a safe internal error', async () => {
    httpApp = await createTestHttpApp({
      restaurantReader: {
        async getProfile() {
          throw new DatabaseError();
        },
      },
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });

    expect(response.statusCode).toBe(500);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
        retryable: true,
      },
    });
  });

  it('never leaks an unexpected error message', async () => {
    httpApp = await createTestHttpApp({
      restaurantReader: {
        async getProfile() {
          throw new Error(
            'connection postgresql://user:secret@localhost SELECT * FROM restaurant',
          );
        },
      },
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant',
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('postgresql');
    expect(response.body).not.toContain('secret');
    expect(response.body).not.toContain('SELECT');
  });

  it('reads the trusted restaurant ID from configuration, not the request', async () => {
    httpApp = await createTestHttpApp({ restaurantId: 'spice_garden' });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/restaurant?restaurantId=attacker',
    });

    // The seeded in-memory profile is tablemate_bistro, so the trusted
    // spice_garden lookup must fail regardless of the query string.
    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'RESTAURANT_NOT_FOUND' },
    });
  });
});
