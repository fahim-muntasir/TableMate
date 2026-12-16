import type { LogLevel } from '../config/log-level.js';

const LEVEL_SEVERITY = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
} as const;

export interface LogContext {
  readonly sessionId?: string;
  readonly turnId?: string;
}

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(context: LogContext): Logger;
}

export interface LoggerOptions {
  readonly level: LogLevel;
  readonly context?: LogContext;
  /** Receives one serialized JSON record per call, without a trailing newline. */
  readonly write?: (line: string) => void;
  readonly now?: () => Date;
  readonly maxDepth?: number;
}

const REDACTED = '[REDACTED]';
const CIRCULAR = '[Circular]';
const TRUNCATED = '[Truncated]';
const DEFAULT_MAX_DEPTH = 6;
// `cookie`/`set-cookie` are included so a future header dump cannot print the
// signed guest token at the default log level.
const SENSITIVE_KEY_PATTERN =
  /(api[_-]?key|apikey|authorization|token|secret|password|cookie)/i;

function sanitize(
  value: unknown,
  depth: number,
  maxDepth: number,
  seen: WeakSet<object>,
): unknown {
  if (value === null) {
    return null;
  }

  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'undefined') {
    return undefined;
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return `[${typeof value}]`;
  }

  const objectValue = value;

  if (depth >= maxDepth) {
    return TRUNCATED;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (seen.has(objectValue)) {
    return CIRCULAR;
  }

  seen.add(objectValue);
  try {
    if (Array.isArray(value)) {
      return value.map((item) =>
        sanitize(item, depth + 1, maxDepth, seen),
      );
    }

    const result = Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key)
          ? REDACTED
          : sanitize(entry, depth + 1, maxDepth, seen),
      ]),
    );
    return result;
  } finally {
    seen.delete(objectValue);
  }
}

function contextFields(context: LogContext): Record<string, string> {
  const fields: Record<string, string> = {};
  if (context.sessionId !== undefined) {
    fields['sessionId'] = context.sessionId;
  }
  if (context.turnId !== undefined) {
    fields['turnId'] = context.turnId;
  }
  return fields;
}

export function createLogger(options: LoggerOptions): Logger {
  const level = options.level;
  const now = options.now ?? (() => new Date());
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const context = options.context ?? {};
  const write =
    options.write ??
    ((line: string): void => {
      process.stderr.write(`${line}\n`);
    });

  const log = (
    recordLevel: LogLevel,
    event: string,
    fields: LogFields = {},
  ): void => {
    if (LEVEL_SEVERITY[recordLevel] < LEVEL_SEVERITY[level]) {
      return;
    }

    const record = {
      timestamp: now().toISOString(),
      level: recordLevel,
      event,
      ...contextFields(context),
      fields: sanitize(fields, 0, maxDepth, new WeakSet()),
    };

    write(JSON.stringify(record));
  };

  return {
    debug: (event, fields) => {
      log('debug', event, fields);
    },
    info: (event, fields) => {
      log('info', event, fields);
    },
    warn: (event, fields) => {
      log('warn', event, fields);
    },
    error: (event, fields) => {
      log('error', event, fields);
    },
    child: (childContext) =>
      createLogger({
        ...options,
        context: { ...context, ...childContext },
      }),
  };
}
