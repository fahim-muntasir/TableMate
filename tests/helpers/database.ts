import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../../src/db/client.js';
import {
  assertSafeTestDatabase,
  requireTestDatabaseUrl,
} from './test-database.js';

export interface TestDatabase {
  readonly database: DatabaseClient;
  readonly url: string;
}

/**
 * Connects one isolated client to TEST_DATABASE_URL and clears the conversation
 * and knowledge tables between tests. The name guard runs before any deletion.
 */
export function useTestDatabase(): TestDatabase {
  const url = requireTestDatabaseUrl();
  assertSafeTestDatabase(url);
  const database = createDatabaseClient(url);

  beforeAll(async () => {
    await database.connect();
  });

  afterAll(async () => {
    await database.disconnect();
  });

  beforeEach(async () => {
    await database.prisma.$executeRaw`
      TRUNCATE TABLE
        "KnowledgeChunk",
        "KnowledgeDocumentIngestion",
        "KnowledgeDocument",
        "KnowledgeCategory",
        "RestaurantProfile",
        "Restaurant",
        "ConversationMessage",
        "ConversationSession",
        "Customer"
      RESTART IDENTITY CASCADE
    `;
  });

  return { database, url };
}
