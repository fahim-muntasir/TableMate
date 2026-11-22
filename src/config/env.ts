import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

export { LOG_LEVELS };
export type { LogLevel };

export interface AppConfig {
  readonly openAiApiKey: string;
  readonly openAiModel: string | undefined;
  readonly logLevel: LogLevel;
  readonly tracingEnabled: boolean;
}

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      ['Invalid environment configuration:', ...issues.map((issue) => `  - ${issue}`)].join(
        '\n',
      ),
    );
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

const optionalModel = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  z
    .string({ error: 'must be a string' })
    .trim()
    .min(1, { error: 'must not be empty' })
    .max(200, { error: 'must be at most 200 characters' })
    .optional(),
);

const tracingEnabled = z
  .preprocess(
    (value) => {
      if (typeof value !== 'string') {
        return value;
      }
      const normalized = value.trim().toLowerCase();
      return normalized === '' ? undefined : normalized;
    },
    z
      .enum(['true', 'false'], { error: "must be 'true' or 'false'" })
      .default('false'),
  )
  .transform((value) => value === 'true');

const envSchema = z.object({
  OPENAI_API_KEY: z
    .string({ error: 'is required' })
    .trim()
    .min(1, { error: 'must not be empty' })
    .max(4096, { error: 'must be at most 4096 characters' }),
  OPENAI_MODEL: optionalModel,
  LOG_LEVEL: z
    .enum(LOG_LEVELS, {
      error: `must be one of: ${LOG_LEVELS.join(', ')}`,
    })
    .default('info'),
  TRACING_ENABLED: tracingEnabled,
});

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path =
      issue.path.length > 0 ? issue.path.map(String).join('.') : 'environment';
    return `${path} ${issue.message}`;
  });
}

/**
 * Pure environment parser. It never reads `process.env` and never loads `.env`,
 * which keeps tests independent of the developer's local configuration.
 */
export function parseEnv(
  source: Readonly<Record<string, string | undefined>>,
): AppConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(formatIssues(result.error));
  }

  const env = result.data;
  return {
    openAiApiKey: env.OPENAI_API_KEY,
    openAiModel: env.OPENAI_MODEL,
    logLevel: env.LOG_LEVEL,
    tracingEnabled: env.TRACING_ENABLED,
  };
}

/**
 * Application entry-point loader. This is the only place that reads `.env`.
 */
export function loadConfig(): AppConfig {
  loadDotenv({ quiet: true });
  return parseEnv(process.env);
}
