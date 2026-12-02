import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { asDatabaseError, DatabaseError } from './errors.js';

export interface DatabaseClient {
  readonly prisma: PrismaClient;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
}

/**
 * Creates the single Prisma client used by one application instance. Callers
 * own its lifetime and must disconnect it during shutdown.
 */
export function createDatabaseClient(connectionString: string): DatabaseClient {
  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    async connect() {
      try {
        await prisma.$connect();
        // Driver adapters connect lazily, so verify the connection now and fail
        // fast at startup instead of on the first customer message.
        await prisma.$queryRaw`SELECT 1`;
      } catch (error) {
        throw asDatabaseError(error) ?? new DatabaseError();
      }
    },
    async disconnect() {
      try {
        await prisma.$disconnect();
      } catch (error) {
        throw asDatabaseError(error) ?? new DatabaseError();
      }
    },
  };
}
