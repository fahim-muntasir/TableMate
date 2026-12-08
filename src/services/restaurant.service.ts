import { DatabaseError, UniqueConstraintError } from '../db/errors.js';
import { DomainError } from '../domain/errors.js';
import {
  createRestaurantInputSchema,
  openingHoursSchema,
  restaurantIdSchema,
  updateRestaurantProfileInputSchema,
  type CreateRestaurantInput,
  type OpeningHoursEntry,
  type UpdateRestaurantProfileInput,
} from '../domain/knowledge.js';
import type {
  RestaurantProfileRecord,
  RestaurantRepository,
} from '../repositories/restaurant.repository.js';
import { parseInput } from './knowledge-validation.js';

export interface RestaurantProfile
  extends Omit<RestaurantProfileRecord, 'openingHours'> {
  readonly openingHours: readonly OpeningHoursEntry[] | null;
}

export interface RestaurantService {
  createRestaurant(input: CreateRestaurantInput): Promise<RestaurantProfile>;
  getProfile(restaurantId: string): Promise<RestaurantProfile>;
  updateProfile(
    restaurantId: string,
    input: UpdateRestaurantProfileInput,
  ): Promise<RestaurantProfile>;
}

export interface RestaurantServiceOptions {
  readonly repository: RestaurantRepository;
}

/**
 * Validates persisted JSON at the read boundary. A malformed row is an internal
 * data error, not a caller validation error, so it maps to a safe DatabaseError.
 */
function toProfile(record: RestaurantProfileRecord): RestaurantProfile {
  if (record.openingHours === null || record.openingHours === undefined) {
    return { ...record, openingHours: null };
  }

  const parsed = openingHoursSchema.safeParse(record.openingHours);
  if (!parsed.success) {
    throw new DatabaseError();
  }

  return { ...record, openingHours: parsed.data };
}

function parseRestaurantId(restaurantId: string): string {
  return parseInput(restaurantIdSchema, restaurantId, 'Invalid restaurant id');
}

export function createRestaurantService({
  repository,
}: RestaurantServiceOptions): RestaurantService {
  return {
    async createRestaurant(input) {
      const parsed = parseInput(
        createRestaurantInputSchema,
        input,
        'Invalid restaurant input',
      );

      try {
        return toProfile(await repository.createWithProfile(parsed));
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new DomainError('RESTAURANT_ALREADY_EXISTS');
        }
        throw error;
      }
    },

    async getProfile(restaurantId) {
      const id = parseRestaurantId(restaurantId);
      const restaurant = await repository.findById(id);

      if (restaurant === null) {
        throw new DomainError('RESTAURANT_NOT_FOUND');
      }

      const profile = await repository.findProfile(id);
      if (profile === null) {
        throw new DomainError('RESTAURANT_PROFILE_NOT_FOUND');
      }

      return toProfile(profile);
    },

    async updateProfile(restaurantId, input) {
      const id = parseRestaurantId(restaurantId);
      const parsed = parseInput(
        updateRestaurantProfileInputSchema,
        input,
        'Invalid restaurant profile input',
      );
      const restaurant = await repository.findById(id);

      if (restaurant === null) {
        throw new DomainError('RESTAURANT_NOT_FOUND');
      }

      const updated = await repository.updateProfile(id, parsed);
      if (updated === null) {
        throw new DomainError('RESTAURANT_PROFILE_NOT_FOUND');
      }

      return toProfile(updated);
    },
  };
}
