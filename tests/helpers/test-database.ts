export function requireTestDatabaseUrl(): string {
  const url = process.env['TEST_DATABASE_URL'];

  if (url === undefined || url.trim().length === 0) {
    throw new Error(
      'TEST_DATABASE_URL is required for the test suite. Create a dedicated PostgreSQL test database and set TEST_DATABASE_URL (see .env.example).',
    );
  }

  return url;
}

/**
 * Prevents a destructive test run against a development or production database.
 * Only the test suite calls this helper.
 */
export function assertSafeTestDatabase(url: string): void {
  let databaseName: string;

  try {
    const parsed = new URL(url);
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  } catch {
    throw new Error(
      'TEST_DATABASE_URL must be a valid PostgreSQL connection URL.',
    );
  }

  if (!databaseName.toLowerCase().endsWith('_test')) {
    throw new Error(
      'Refusing to run destructive database tests: the TEST_DATABASE_URL database name must end in "_test".',
    );
  }
}
