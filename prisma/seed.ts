import { loadDatabaseUrl } from '../src/config/env.js';
import { createDatabaseClient } from '../src/db/client.js';
import { seedDatabase } from './seed-data.js';

async function main(): Promise<void> {
  const database = createDatabaseClient(loadDatabaseUrl());

  try {
    await database.connect();
    const counts = await seedDatabase(database.prisma);
    console.log(
      `Seed complete: ${counts.restaurants} restaurants, ${counts.categories} categories, ${counts.documents} documents.`,
    );
  } finally {
    await database.disconnect();
  }
}

main().catch((error: unknown) => {
  // Do not print database URLs, SQL, or provider payloads.
  console.error('Seeding failed. Check DATABASE_URL and the migration state.');
  console.error(error instanceof Error ? error.name : typeof error);
  process.exitCode = 1;
});
