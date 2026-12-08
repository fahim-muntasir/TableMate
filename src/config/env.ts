import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

export { LOG_LEVELS };
export type { LogLevel };

export interface AppConfig {
  readonly googleApiKey: string;
  readonly geminiModel: string;
  readonly databaseUrl: string;
  readonly logLevel: LogLevel;
  /** Optional so the terminal interface can run without a Telegram bot. */
  readonly telegramBotToken: string | undefined;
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

const modelName = z
  .string({ error: 'is required' })
  .trim()
  .min(1, { error: 'must not be empty' })
  .max(200, { error: 'must be at most 200 characters' });

const databaseUrlSchema = z
  .string({ error: 'is required' })
  .trim()
  .min(1, { error: 'must not be empty' })
  .max(4096, { error: 'must be at most 4096 characters' })
  .refine(
    (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
    { error: 'must be a PostgreSQL connection URL' },
  );

const databaseEnvSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
});

const envSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: z
    .string({ error: 'is required' })
    .trim()
    .min(1, { error: 'must not be empty' })
    .max(4096, { error: 'must be at most 4096 characters' }),
  GEMINI_MODEL: modelName,
  DATABASE_URL: databaseUrlSchema,
  TELEGRAM_BOT_TOKEN: z
    .string()
    .trim()
    .max(4096, { error: 'must be at most 4096 characters' })
    .optional(),
  LOG_LEVEL: z
    .enum(LOG_LEVELS, {
      error: `must be one of: ${LOG_LEVELS.join(', ')}`,
    })
    .default('info'),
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
  const telegramBotToken =
    env.TELEGRAM_BOT_TOKEN === undefined || env.TELEGRAM_BOT_TOKEN.length === 0
      ? undefined
      : env.TELEGRAM_BOT_TOKEN;

  return {
    googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL,
    telegramBotToken,
  };
}

/** Fails fast for the Telegram entry point without requiring the token elsewhere. */
export function requireTelegramBotToken(config: AppConfig): string {
  if (config.telegramBotToken === undefined) {
    throw new ConfigError([
      'TELEGRAM_BOT_TOKEN is required to run the Telegram bot',
    ]);
  }

  return config.telegramBotToken;
}

/**
 * Application entry-point loader. This is the only place that reads `.env`.
 */
export function loadConfig(): AppConfig {
  loadDotenv({ quiet: true });
  return parseEnv(process.env);
}

/**
 * Database-only loader for operational scripts such as seeding. It validates
 * the connection URL without requiring provider credentials.
 */
export function parseDatabaseUrl(
  source: Readonly<Record<string, string | undefined>>,
): string {
  const result = databaseEnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(formatIssues(result.error));
  }

  return result.data.DATABASE_URL;
}

export function loadDatabaseUrl(): string {
  loadDotenv({ quiet: true });
  return parseDatabaseUrl(process.env);
}
