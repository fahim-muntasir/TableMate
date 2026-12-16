import { describe, expect, it, vi } from 'vitest';
import type { LogLevel } from '../../../src/config/log-level.js';
import { createLogger } from '../../../src/logging/logger.js';

interface CapturedLogger {
  readonly lines: string[];
  readonly logger: ReturnType<typeof createLogger>;
}

function capture(level: LogLevel = 'debug'): CapturedLogger {
  const lines: string[] = [];
  const logger = createLogger({
    level,
    write: (line) => {
      lines.push(line);
    },
    now: () => new Date('2026-01-01T00:00:00.000Z'),
  });
  return { lines, logger };
}

function parseRecord(line: string | undefined): Record<string, unknown> {
  if (line === undefined) {
    throw new Error('expected a log line');
  }
  return JSON.parse(line) as Record<string, unknown>;
}

describe('createLogger', () => {
  it('writes one JSON record per call to the provided writer', () => {
    const { lines, logger } = capture();

    logger.info('app.start', { app: 'tablemate' });

    expect(lines).toHaveLength(1);
    expect(parseRecord(lines[0])).toEqual({
      timestamp: '2026-01-01T00:00:00.000Z',
      level: 'info',
      event: 'app.start',
      fields: { app: 'tablemate' },
    });
  });

  it('includes an empty fields object when none are supplied', () => {
    const { lines, logger } = capture();

    logger.warn('cart.empty');

    expect(parseRecord(lines[0])).toMatchObject({
      level: 'warn',
      event: 'cart.empty',
      fields: {},
    });
  });

  it('filters records below the configured level', () => {
    const { lines, logger } = capture('warn');

    logger.debug('debug.event');
    logger.info('info.event');
    logger.warn('warn.event');
    logger.error('error.event');

    expect(lines.map((line) => parseRecord(line)['event'])).toEqual([
      'warn.event',
      'error.event',
    ]);
  });

  it('redacts sensitive keys at the top level and in nested structures', () => {
    const { lines, logger } = capture();

    logger.info('config.loaded', {
      apiKey: 'sk-should-not-appear',
      nested: {
        Authorization: 'Bearer secret-token',
        password: 'hunter2',
        safe: 'visible',
        list: [{ clientSecret: 'nope' }],
      },
    });

    const record = parseRecord(lines[0]);
    expect(record['fields']).toEqual({
      apiKey: '[REDACTED]',
      nested: {
        Authorization: '[REDACTED]',
        password: '[REDACTED]',
        safe: 'visible',
        list: [{ clientSecret: '[REDACTED]' }],
      },
    });
    expect(lines[0]).not.toContain('sk-should-not-appear');
    expect(lines[0]).not.toContain('hunter2');
  });

  it('redacts cookie headers so the guest token never reaches the log', () => {
    const { lines, logger } = capture();

    logger.info('http.headers', {
      cookie: 'tm_guest=v1.guest_abc.1700000000.signature',
      headers: { 'set-cookie': 'tm_guest=v1.guest_abc.1700000000.signature' },
      'Set-Cookie': 'tm_guest=v1.guest_abc.1700000000.signature',
    });

    const record = parseRecord(lines[0]);
    expect(record['fields']).toEqual({
      cookie: '[REDACTED]',
      headers: { 'set-cookie': '[REDACTED]' },
      'Set-Cookie': '[REDACTED]',
    });
    expect(lines[0]).not.toContain('guest_abc');
  });

  it('merges child context into every record', () => {
    const { lines, logger } = capture();
    const child = logger.child({ sessionId: 'sess_test', turnId: 'turn_1' });

    child.info('turn.start', { inputLength: 12 });

    expect(parseRecord(lines[0])).toEqual({
      timestamp: '2026-01-01T00:00:00.000Z',
      level: 'info',
      event: 'turn.start',
      sessionId: 'sess_test',
      turnId: 'turn_1',
      fields: { inputLength: 12 },
    });
  });

  it('does not mutate the parent context when creating a child', () => {
    const { lines, logger } = capture();
    const child = logger.child({ sessionId: 'sess_test' });

    child.info('child.event');
    logger.info('parent.event');

    expect(parseRecord(lines[0])['sessionId']).toBe('sess_test');
    expect(parseRecord(lines[1])['sessionId']).toBeUndefined();
  });

  it('handles circular references without throwing', () => {
    const { lines, logger } = capture();
    const fields: Record<string, unknown> = { name: 'loop' };
    fields['self'] = fields;

    expect(() => {
      logger.info('circular.event', fields);
    }).not.toThrow();

    expect(parseRecord(lines[0])['fields']).toEqual({
      name: 'loop',
      self: '[Circular]',
    });
  });

  it('serializes errors without stack traces', () => {
    const { lines, logger } = capture();

    logger.error('failure', { error: new Error('boom') });

    const fields = parseRecord(lines[0])['fields'] as Record<string, unknown>;
    expect(fields['error']).toEqual({ name: 'Error', message: 'boom' });
    expect(lines[0]).not.toContain('at ');
  });

  it('truncates values beyond the configured depth', () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: 'info',
      write: (line) => {
        lines.push(line);
      },
      maxDepth: 2,
    });

    logger.info('deep.event', { a: { b: { c: 1 } } });

    const fields = parseRecord(lines[0])['fields'] as Record<string, unknown>;
    expect(fields['a']).toEqual({ b: '[Truncated]' });
  });

  it('writes to stderr, never stdout, by default', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    try {
      const logger = createLogger({ level: 'info' });
      logger.info('boot');

      expect(stderr).toHaveBeenCalledTimes(1);
      expect(stdout).not.toHaveBeenCalled();
      expect(String(stderr.mock.calls[0]?.[0])).toContain('"event":"boot"');
    } finally {
      stderr.mockRestore();
      stdout.mockRestore();
    }
  });
});
