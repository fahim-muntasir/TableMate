import { DatabaseError, UniqueConstraintError, asDatabaseError } from '../db/errors.js';
import type { PrismaClient } from '../generated/prisma/client.js';

export interface CustomerRecord {
  readonly id: string;
  readonly telegramUserId: bigint | null;
  readonly webGuestId: string | null;
}

export interface CustomerRepository {
  findOrCreateByTelegramId(telegramUserId: bigint): Promise<CustomerRecord>;
  findOrCreateByWebGuestId(webGuestId: string): Promise<CustomerRecord>;
  findByWebGuestId(webGuestId: string): Promise<CustomerRecord | null>;
}

const CUSTOMER_SELECT = {
  id: true,
  telegramUserId: true,
  webGuestId: true,
} as const;

function toRecord(customer: {
  id: string;
  telegramUserId: bigint | null;
  webGuestId: string | null;
}): CustomerRecord {
  return {
    id: customer.id,
    telegramUserId: customer.telegramUserId,
    webGuestId: customer.webGuestId,
  };
}

export function createCustomerRepository(prisma: PrismaClient): CustomerRepository {
  async function findExisting(
    where: { telegramUserId: bigint } | { webGuestId: string },
  ): Promise<CustomerRecord | null> {
    try {
      const customer = await prisma.customer.findUnique({
        where,
        select: CUSTOMER_SELECT,
      });

      return customer === null ? null : toRecord(customer);
    } catch (error) {
      throw asDatabaseError(error) ?? error;
    }
  }

  /**
   * Shared create-or-read policy for both identity columns. A concurrent
   * creator that loses the unique race re-reads the winner's row.
   */
  async function findOrCreate(
    read: () => Promise<CustomerRecord | null>,
    create: () => Promise<CustomerRecord>,
  ): Promise<CustomerRecord> {
    const existing = await read();
    if (existing !== null) {
      return existing;
    }

    try {
      return await create();
    } catch (error) {
      const databaseError = asDatabaseError(error);
      if (databaseError === undefined) {
        throw error;
      }
      if (!(databaseError instanceof UniqueConstraintError)) {
        throw databaseError;
      }

      // Two concurrent first requests can race the upsert. The winner's row is
      // committed when the unique violation is reported, so re-read it.
      const raced = await read();
      if (raced === null) {
        throw databaseError;
      }
      return raced;
    }
  }

  return {
    async findOrCreateByTelegramId(telegramUserId) {
      return findOrCreate(
        () => findExisting({ telegramUserId }),
        async () => {
          try {
            const customer = await prisma.customer.upsert({
              where: { telegramUserId },
              create: { telegramUserId },
              update: {},
              select: CUSTOMER_SELECT,
            });

            return toRecord(customer);
          } catch (error) {
            throw asDatabaseError(error) ?? error;
          }
        },
      );
    },

    async findOrCreateByWebGuestId(webGuestId) {
      return findOrCreate(
        () => findExisting({ webGuestId }),
        async () => {
          try {
            const customer = await prisma.customer.upsert({
              where: { webGuestId },
              create: { webGuestId },
              update: {},
              select: CUSTOMER_SELECT,
            });

            return toRecord(customer);
          } catch (error) {
            throw asDatabaseError(error) ?? error;
          }
        },
      );
    },

    async findByWebGuestId(webGuestId) {
      return findExisting({ webGuestId });
    },
  };
}
