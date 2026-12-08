import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { asDatabaseError } from '../db/errors.js';
import type { RestaurantProfileFields } from '../domain/knowledge.js';

export interface RestaurantRecord {
  readonly id: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface RestaurantProfileRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly name: string;
  readonly description: string | null;
  readonly introduction: string | null;
  readonly addressLine1: string | null;
  readonly addressLine2: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly country: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly website: string | null;
  readonly timezone: string | null;
  /** Raw JSON; the service validates it before returning it to callers. */
  readonly openingHours: unknown;
  readonly generalInfo: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateRestaurantData {
  readonly id: string;
  readonly profile: RestaurantProfileFields;
}

export interface UpdateRestaurantProfileData {
  readonly name?: string | undefined;
  readonly description?: string | null | undefined;
  readonly introduction?: string | null | undefined;
  readonly addressLine1?: string | null | undefined;
  readonly addressLine2?: string | null | undefined;
  readonly city?: string | null | undefined;
  readonly postalCode?: string | null | undefined;
  readonly country?: string | null | undefined;
  readonly phone?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly website?: string | null | undefined;
  readonly timezone?: string | null | undefined;
  readonly openingHours?: readonly unknown[] | null | undefined;
  readonly generalInfo?: string | null | undefined;
}

export interface RestaurantRepository {
  createWithProfile(input: CreateRestaurantData): Promise<RestaurantProfileRecord>;
  upsertWithProfile(input: CreateRestaurantData): Promise<RestaurantProfileRecord>;
  findById(id: string): Promise<RestaurantRecord | null>;
  findProfile(restaurantId: string): Promise<RestaurantProfileRecord | null>;
  updateProfile(
    restaurantId: string,
    input: UpdateRestaurantProfileData,
  ): Promise<RestaurantProfileRecord | null>;
}

interface ProfileRow {
  id: string;
  restaurantId: string;
  name: string;
  description: string | null;
  introduction: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  timezone: string | null;
  openingHours: Prisma.JsonValue | null;
  generalInfo: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const profileSelect = {
  id: true,
  restaurantId: true,
  name: true,
  description: true,
  introduction: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  postalCode: true,
  country: true,
  phone: true,
  email: true,
  website: true,
  timezone: true,
  openingHours: true,
  generalInfo: true,
  createdAt: true,
  updatedAt: true,
} as const;

function withoutUndefined<T extends Record<string, unknown>>(
  value: T,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

function toJsonInput(
  value: unknown,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
  if (value === null) {
    return Prisma.DbNull;
  }

  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function toProfileRecord(row: ProfileRow): RestaurantProfileRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    description: row.description,
    introduction: row.introduction,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    postalCode: row.postalCode,
    country: row.country,
    phone: row.phone,
    email: row.email,
    website: row.website,
    timezone: row.timezone,
    openingHours: row.openingHours,
    generalInfo: row.generalInfo,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function optionalProfileData(
  profile: Omit<RestaurantProfileFields, 'name'>,
): Record<string, unknown> {
  return withoutUndefined({
    description: profile.description,
    introduction: profile.introduction,
    addressLine1: profile.addressLine1,
    addressLine2: profile.addressLine2,
    city: profile.city,
    postalCode: profile.postalCode,
    country: profile.country,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    timezone: profile.timezone,
    openingHours:
      profile.openingHours === undefined
        ? undefined
        : toJsonInput(profile.openingHours),
    generalInfo: profile.generalInfo,
  });
}

export function createRestaurantRepository(
  prisma: PrismaClient,
): RestaurantRepository {
  async function findProfile(
    restaurantId: string,
  ): Promise<RestaurantProfileRecord | null> {
    try {
      const row = await prisma.restaurantProfile.findUnique({
        where: { restaurantId },
        select: profileSelect,
      });

      return row === null ? null : toProfileRecord(row);
    } catch (error) {
      throw asDatabaseError(error) ?? error;
    }
  }

  return {
    async createWithProfile({ id, profile }) {
      try {
        return await prisma.$transaction(async (tx) => {
          await tx.restaurant.create({ data: { id } });
          const row = await tx.restaurantProfile.create({
            data: {
              restaurantId: id,
              name: profile.name,
              ...optionalProfileData(profile),
            },
            select: profileSelect,
          });

          return toProfileRecord(row);
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async upsertWithProfile({ id, profile }) {
      try {
        return await prisma.$transaction(async (tx) => {
          await tx.restaurant.upsert({
            where: { id },
            create: { id },
            update: {},
          });

          const row = await tx.restaurantProfile.upsert({
            where: { restaurantId: id },
            create: {
              restaurantId: id,
              name: profile.name,
              ...optionalProfileData(profile),
            },
            update: {
              name: profile.name,
              ...optionalProfileData(profile),
            },
            select: profileSelect,
          });

          return toProfileRecord(row);
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findById(id) {
      try {
        const row = await prisma.restaurant.findUnique({
          where: { id },
          select: { id: true, createdAt: true, updatedAt: true },
        });

        return row;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    findProfile,

    async updateProfile(restaurantId, input) {
      try {
        const data = withoutUndefined({
          name: input.name,
          description: input.description,
          introduction: input.introduction,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2,
          city: input.city,
          postalCode: input.postalCode,
          country: input.country,
          phone: input.phone,
          email: input.email,
          website: input.website,
          timezone: input.timezone,
          openingHours:
            input.openingHours === undefined
              ? undefined
              : toJsonInput(input.openingHours),
          generalInfo: input.generalInfo,
        }) as Prisma.RestaurantProfileUncheckedUpdateManyInput;

        const result = await prisma.restaurantProfile.updateMany({
          where: { restaurantId },
          data,
        });

        return result.count === 0 ? null : await findProfile(restaurantId);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },
  };
}
