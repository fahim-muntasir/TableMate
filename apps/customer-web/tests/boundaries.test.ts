import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest runs the workspace from the package root; the tests assert the
// expected files exist, so a wrong root fails loudly instead of silently.
const WEB_ROOT = process.cwd();
const SOURCE_DIRS = ['app', 'components', 'lib'] as const;

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = join(directory, entry.name);

    if (entry.isDirectory()) {
      return walk(absolute);
    }

    return /\.(ts|tsx)$/.test(entry.name) ? [absolute] : [];
  });
}

function modulePath(file: string): string {
  return relative(WEB_ROOT, file).replaceAll('\\', '/');
}

const sourceFiles = SOURCE_DIRS.flatMap((directory) =>
  walk(join(WEB_ROOT, directory)),
);

const FORBIDDEN_IMPORTS: readonly { readonly pattern: RegExp; readonly reason: string }[] =
  [
    {
      pattern: /from\s+['"](?:\.\.\/)+src\//,
      reason: 'import backend source',
    },
    {
      pattern: /from\s+['"](?:@prisma|prisma)(?:\/|['"])/,
      reason: 'import Prisma',
    },
    {
      pattern: /from\s+['"]@ai-sdk\//,
      reason: 'import an AI provider',
    },
    {
      pattern: /from\s+['"]ai(?:\/|['"])/,
      reason: 'import the AI SDK',
    },
    {
      pattern: /from\s+['"]grammy['"]/,
      reason: 'import the Telegram adapter',
    },
    {
      pattern: /from\s+['"]fastify['"]/,
      reason: 'import the backend HTTP adapter',
    },
    {
      pattern: /from\s+['"]@tablemate\/(?!contracts['"])/,
      reason: 'import a workspace package other than the shared contracts',
    },
  ];

describe('customer web import boundaries', () => {
  it('finds the application sources', () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    expect(sourceFiles.map(modulePath)).toContain('app/page.tsx');
  });

  it('never imports backend, persistence, provider, or adapter code', () => {
    for (const file of sourceFiles) {
      const source = readFileSync(file, 'utf8');

      for (const { pattern, reason } of FORBIDDEN_IMPORTS) {
        expect(source, `${modulePath(file)} must not ${reason}`).not.toMatch(
          pattern,
        );
      }
    }
  });

  it('never exposes a public environment variable', () => {
    for (const file of sourceFiles) {
      expect(readFileSync(file, 'utf8'), modulePath(file)).not.toMatch(
        /NEXT_PUBLIC_/,
      );
    }
  });

  it('reads process.env only in the server-side base URL module', () => {
    const envReaders = sourceFiles
      .filter((file) => readFileSync(file, 'utf8').includes('process.env'))
      .map(modulePath);

    expect(envReaders).toEqual(['lib/api/base-url.ts']);
  });

  it('keeps client components away from server-only modules', () => {
    const clientFiles = sourceFiles.filter((file) =>
      readFileSync(file, 'utf8').trimStart().startsWith("'use client'"),
    );

    expect(clientFiles.length).toBeGreaterThan(0);

    for (const file of clientFiles) {
      const source = readFileSync(file, 'utf8');
      expect(source, modulePath(file)).not.toMatch(
        /from\s+['"](?:\.\.\/)+lib\/api/,
      );
      expect(source, modulePath(file)).not.toMatch(/from\s+['"]node:/);
    }
  });

  it('never renders untrusted text as HTML', () => {
    for (const file of sourceFiles) {
      const source = readFileSync(file, 'utf8');
      expect(source, modulePath(file)).not.toMatch(
        /dangerouslySetInnerHTML|\.innerHTML\b/,
      );
    }
  });

  it('keeps the chat browser-only with no storage or streaming transport', () => {
    const chatFiles = sourceFiles.filter((file) => {
      const path = modulePath(file);
      return path.startsWith('components/chat/') || path.startsWith('lib/chat/');
    });

    expect(chatFiles.length).toBeGreaterThan(0);

    for (const file of chatFiles) {
      const source = readFileSync(file, 'utf8');
      expect(source, modulePath(file)).not.toMatch(
        /localStorage|sessionStorage/,
      );
      expect(source, modulePath(file)).not.toMatch(/EventSource|WebSocket/);
      expect(source, modulePath(file)).not.toMatch(
        /confirmationId|confirmation_id/,
      );
      expect(source, modulePath(file)).not.toMatch(
        /\/api\/v1\/orders\/[^'"`]*\/confirm/,
      );
      expect(source, modulePath(file)).not.toMatch(/\bsessionId\b/);
      expect(source, modulePath(file)).not.toMatch(
        /from\s+['"](?:\.\.\/)+lib\/api/,
      );
      expect(source, modulePath(file)).not.toMatch(/from\s+['"]node:/);
    }
  });

  it('ships the rich chat presentation components and add-to-cart hook', () => {
    const files = sourceFiles.map(modulePath);

    expect(files).toContain('components/chat/chat-presentation.tsx');
    expect(files).toContain('components/chat/food-card.tsx');
    expect(files).toContain('components/chat/food-detail-dialog.tsx');
    expect(files).toContain('components/chat/food-detail-panel.tsx');
    expect(files).toContain('lib/cart/use-add-to-cart.ts');
  });

  it('ships a chat page and a client shell', () => {
    expect(sourceFiles.map(modulePath)).toContain('app/chat/page.tsx');
    expect(sourceFiles.map(modulePath)).toContain(
      'components/chat/chat-shell.tsx',
    );
    expect(sourceFiles.map(modulePath)).toContain('lib/chat/chat-api.ts');
  });

  it('ships cart and order pages and their browser views', () => {
    const files = sourceFiles.map(modulePath);

    expect(files).toContain('app/cart/page.tsx');
    expect(files).toContain('app/orders/[orderId]/page.tsx');
    expect(files).toContain('components/cart/cart-view.tsx');
    expect(files).toContain('components/order/order-panel.tsx');
    expect(files).toContain('components/order/order-details-view.tsx');
    expect(files).toContain('lib/cart/cart-api.ts');
    expect(files).toContain('lib/orders/order-api.ts');
  });

  it('keeps cart and order browser code free of storage and confirmation paths', () => {
    const storeFiles = sourceFiles.filter((file) => {
      const path = modulePath(file);
      return (
        path.startsWith('app/cart/') ||
        path.startsWith('app/orders/') ||
        path.startsWith('components/cart/') ||
        path.startsWith('components/order/') ||
        path.startsWith('lib/cart/') ||
        path.startsWith('lib/http/') ||
        path.startsWith('lib/orders/')
      );
    });

    expect(storeFiles.length).toBeGreaterThan(0);

    for (const file of storeFiles) {
      const source = readFileSync(file, 'utf8');
      expect(source, modulePath(file)).not.toMatch(
        /localStorage|sessionStorage/,
      );
      expect(source, modulePath(file)).not.toMatch(/EventSource|WebSocket/);
      expect(source, modulePath(file)).not.toMatch(
        /confirmationId|confirmation_id/,
      );
      expect(source, modulePath(file)).not.toMatch(
        /\/api\/v1\/orders\/[^'"`]*\/confirm/,
      );
      expect(source, modulePath(file)).not.toMatch(/\bsessionId\b/);
      expect(source, modulePath(file)).not.toMatch(
        /from\s+['"](?:\.\.\/)+lib\/api/,
      );
      expect(source, modulePath(file)).not.toMatch(/from\s+['"]node:/);
    }
  });
});
