import { DatabaseError, UniqueConstraintError, asDatabaseError } from '../db/errors.js';
import type { PrismaClient } from '../generated/prisma/client.js';

export interface CustomerRecord {
  readonly id: string;
  readonly telegramUserId: bigint;
}

export interface CustomerRepository {
  findOrCreateByTelegramId(telegramUserId: bigint): Promise<CustomerRecord>;
}

function toRecord(customer: {
  id: string;
  telegramUserId: bigint | null;
}): CustomerRecord {
  if (customer.telegramUserId === null) {
    throw new DatabaseError();
  }

  return { id: customer.id, telegramUserId: customer.telegramUserId };
}

export function createCustomerRepository(prisma: PrismaClient): CustomerRepository {
  async function findExisting(telegramUserId: bigint): Promise<CustomerRecord | null> {
    try {
      const customer = await prisma.customer.findUnique({
        where: { telegramUserId },
        select: { id: true, telegramUserId: true },
      });

      return customer === null ? null : toRecord(customer);
    } catch (error) {
      throw asDatabaseError(error) ?? error;
    }
  }

  return {
    async findOrCreateByTelegramId(telegramUserId) {
      try {
        const customer = await prisma.customer.upsert({
          where: { telegramUserId },
          create: { telegramUserId },
          update: {},
          select: { id: true, telegramUserId: true },
        });

        return toRecord(customer);
      } catch (error) {
        const databaseError = asDatabaseError(error);
        if (databaseError === undefined) {
          throw error;
        }
        if (!(databaseError instanceof UniqueConstraintError)) {
          throw databaseError;
        }

        // Two concurrent first messages can race the upsert. The winner's row
        // is committed when the unique violation is reported, so re-read it.
        const existing = await findExisting(telegramUserId);
        if (existing === null) {
          throw databaseError;
        }
        return existing;
      }
    },
  };
}
