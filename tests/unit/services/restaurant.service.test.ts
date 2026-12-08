import { describe, expect, it } from 'vitest';
import { DatabaseError } from '../../../src/db/errors.js';
import { DomainError } from '../../../src/domain/errors.js';
import type { CreateRestaurantInput } from '../../../src/domain/knowledge.js';
import { createRestaurantService } from '../../../src/services/restaurant.service.js';
import { createInMemoryRestaurantRepository } from '../../helpers/in-memory-knowledge-repositories.js';

const RESTAURANT_ID = 'tablemate_bistro';

function createHarness() {
  const repository = createInMemoryRestaurantRepository();
  const service = createRestaurantService({ repository });
  return { repository, service };
}

function validInput(
  overrides: Partial<CreateRestaurantInput> = {},
): CreateRestaurantInput {
  return {
    id: RESTAURANT_ID,
    profile: {
      name: 'TableMate Bistro',
      description: 'A neighbourhood bistro.',
      city: 'Dhaka',
      country: 'Bangladesh',
      phone: '+880 2 5550 1234',
      timezone: 'Asia/Dhaka',
      openingHours: [{ day: 'monday', opens: '11:00', closes: '22:30' }],
    },
    ...overrides,
  };
}

async function expectDomainError(
  operation: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(operation).rejects.toBeInstanceOf(DomainError);
  await operation.catch((error: unknown) => {
    expect(error).toMatchObject({ code });
  });
}

describe('RestaurantService', () => {
  it('creates a restaurant and returns its profile', async () => {
    const { service } = createHarness();

    const created = await service.createRestaurant(validInput());

    expect(created).toMatchObject({
      restaurantId: RESTAURANT_ID,
      name: 'TableMate Bistro',
      city: 'Dhaka',
      openingHours: [{ day: 'monday', opens: '11:00', closes: '22:30' }],
    });
    expect(created.createdAt).toBeInstanceOf(Date);
  });

  it('retrieves a stored profile', async () => {
    const { service } = createHarness();
    await service.createRestaurant(validInput());

    await expect(service.getProfile(RESTAURANT_ID)).resolves.toMatchObject({
      restaurantId: RESTAURANT_ID,
      name: 'TableMate Bistro',
    });
  });

  it('rejects duplicate restaurants', async () => {
    const { service } = createHarness();
    await service.createRestaurant(validInput());

    await expectDomainError(
      service.createRestaurant(validInput()),
      'RESTAURANT_ALREADY_EXISTS',
    );
  });

  it('updates selected profile fields and keeps the rest', async () => {
    const { service } = createHarness();
    await service.createRestaurant(validInput());

    const updated = await service.updateProfile(RESTAURANT_ID, {
      phone: '+880 2 9999 0000',
      openingHours: [{ day: 'sunday', opens: '12:00', closes: '21:00' }],
    });

    expect(updated.phone).toBe('+880 2 9999 0000');
    expect(updated.name).toBe('TableMate Bistro');
    expect(updated.openingHours).toEqual([
      { day: 'sunday', opens: '12:00', closes: '21:00' },
    ]);
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      updated.createdAt.getTime(),
    );
  });

  it('reports a missing restaurant', async () => {
    const { service } = createHarness();

    await expectDomainError(
      service.getProfile(RESTAURANT_ID),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.updateProfile(RESTAURANT_ID, { phone: '+880 2 5550 1234' }),
      'RESTAURANT_NOT_FOUND',
    );
  });

  it('reports a restaurant without a profile', async () => {
    const { repository, service } = createHarness();
    repository.seedRestaurantRow(RESTAURANT_ID);

    await expectDomainError(
      service.getProfile(RESTAURANT_ID),
      'RESTAURANT_PROFILE_NOT_FOUND',
    );
    await expectDomainError(
      service.updateProfile(RESTAURANT_ID, { phone: '+880 2 5550 1234' }),
      'RESTAURANT_PROFILE_NOT_FOUND',
    );
  });

  it('validates identifiers and profile input', async () => {
    const { service } = createHarness();

    await expectDomainError(
      service.createRestaurant(validInput({ id: 'TableMate' })),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.createRestaurant(
        validInput({ profile: { ...validInput().profile, name: '' } }),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.updateProfile(RESTAURANT_ID, {}),
      'VALIDATION_ERROR',
    );
  });

  it('maps malformed persisted opening hours to a safe database error', async () => {
    const { repository, service } = createHarness();
    await service.createRestaurant(validInput());

    const stored = repository.profiles.get(RESTAURANT_ID);
    if (stored === undefined) {
      throw new Error('expected a stored profile');
    }
    repository.profiles.set(RESTAURANT_ID, {
      ...stored,
      openingHours: [{ day: 'monday' }],
    });

    await expect(service.getProfile(RESTAURANT_ID)).rejects.toBeInstanceOf(
      DatabaseError,
    );
  });
});
