import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = readdirSync(sourceDir).filter((file) => file.endsWith('.ts'));
const importPattern = /(?:from\s+|import\s*\()\s*['"]([^'"]+)['"]/g;

function importSpecifiers(source: string): readonly string[] {
  return [...source.matchAll(importPattern)].map((match) => match[1] ?? '');
}

describe('contracts package boundaries', () => {
  it('contains contract modules', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s imports only zod and relative modules', (file) => {
    const source = readFileSync(join(sourceDir, file), 'utf8');

    for (const specifier of importSpecifiers(source)) {
      const allowed = specifier === 'zod' || specifier.startsWith('./');
      expect(allowed, `${file} imports ${specifier}`).toBe(true);
    }
  });

  it.each(files)('%s uses no Node or backend APIs', (file) => {
    const source = readFileSync(join(sourceDir, file), 'utf8');

    expect(source).not.toContain("'node:");
    expect(source).not.toContain("'@prisma/");
    expect(source).not.toContain('process.env');
    expect(source).not.toContain('require(');
  });
});
