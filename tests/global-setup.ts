import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import 'dotenv/config';
import {
  assertSafeTestDatabase,
  requireTestDatabaseUrl,
} from './helpers/test-database.js';

function redact(text: string, url: string): string {
  return text.split(url).join('[TEST_DATABASE_URL]');
}

function outputFrom(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return '';
  }

  const candidate = error as { stdout?: unknown; stderr?: unknown };
  const stdout = typeof candidate.stdout === 'string' ? candidate.stdout : '';
  const stderr = typeof candidate.stderr === 'string' ? candidate.stderr : '';
  return `${stdout}${stderr}`.trim();
}

/**
 * Applies the checked-in migrations to the dedicated test database before any
 * suite runs. The application database is never touched.
 */
export default function setup(): void {
  const url = requireTestDatabaseUrl();
  assertSafeTestDatabase(url);

  try {
    execFileSync(
      process.execPath,
      [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
        encoding: 'utf8',
      },
    );
  } catch (error) {
    const output = redact(outputFrom(error), url);
    throw new Error(
      [
        'Could not apply migrations to the test database. Check TEST_DATABASE_URL and PostgreSQL availability.',
        output.length > 0 ? output : undefined,
      ]
        .filter((line): line is string => line !== undefined)
        .join('\n'),
    );
  }
}
