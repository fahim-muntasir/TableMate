import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const httpDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'src', 'http');
const files = readdirSync(httpDir).filter((file) => file.endsWith('.ts'));
const importPattern = /(?:from\s+|import\s*\()\s*['"]([^'"]+)['"]/g;

const FORBIDDEN_SPECIFIERS = [
  '@prisma/',
  'generated/prisma',
  '../repositories/',
  '../db/',
  '../cli/',
  '../telegram/',
  '../agent/',
  '../session/',
  '../embeddings/',
  '../data/',
  '../knowledge-ingest',
  'evaluation/',
];

function importSpecifiers(source: string): readonly string[] {
  return [...source.matchAll(importPattern)].map((match) => match[1] ?? '');
}

function sourceOf(file: string): string {
  return readFileSync(join(httpDir, file), 'utf8');
}

describe('HTTP adapter boundaries', () => {
  it('contains the adapter modules', () => {
    expect(files.sort()).toEqual([
      'cart-routes.ts',
      'chat-queue.ts',
      'envelope.ts',
      'errors.ts',
      'guest-cookie.ts',
      'main.ts',
      'message-routes.ts',
      'order-routes.ts',
      'origin-guard.ts',
      'rate-limit-policy.ts',
      'rate-limiter.ts',
      'server.ts',
      'session-routes.ts',
      'turn-serializer.ts',
    ]);
  });

  it.each(files)('%s does not reach into persistence or other interfaces', (file) => {
    for (const specifier of importSpecifiers(sourceOf(file))) {
      for (const forbidden of FORBIDDEN_SPECIFIERS) {
        expect(
          specifier.includes(forbidden),
          `${file} imports ${specifier}`,
        ).toBe(false);
      }
    }
  });

  it('keeps composition wiring out of the route module', () => {
    expect(sourceOf('server.ts')).not.toContain('composition');
    expect(sourceOf('session-routes.ts')).not.toContain('composition');
    expect(sourceOf('errors.ts')).not.toContain('composition');
    expect(sourceOf('main.ts')).toContain('createAppServices');
  });

  it('never reads process.env outside the shared config loader', () => {
    for (const file of files) {
      expect(sourceOf(file)).not.toContain('process.env');
    }
  });

  it('never puts an internal session or customer ID into the guest cookie', () => {
    const source = sourceOf('guest-cookie.ts');

    expect(source).not.toContain('session_');
    expect(source).not.toContain('customerId');
  });
});
