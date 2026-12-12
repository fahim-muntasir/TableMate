import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

export { LOG_LEVELS };
export type { LogLevel };

export interface AppConfig {
  readonly googleApiKey: string;
  readonly geminiModel: string;
  readonly embeddingModel: string;
  readonly embeddingMaxRetries: number;
  readonly embeddingTimeoutMs: number;
  readonly databaseUrl: string;
  readonly logLevel: LogLevel;
  /** Local port for the HTTP API adapter. */
  readonly apiPort: number;
  /** True when NODE_ENV is production; controls the Secure cookie attribute. */
  readonly isProduction: boolean;
  /** Trusted tenant used for agent knowledge retrieval; never model supplied. */
  readonly restaurantId: string;
  /** Optional so interfaces that do not authenticate web guests can run. */
  readonly webSessionSecret: string | undefined;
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

const optionalModelName = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim().length === 0 ? undefined : value,
  modelName.default('gemini-embedding-001'),
);

const databaseUrlSchema = z
  .string({ error: 'is required' })
  .trim()
  .min(1, { error: 'must not be empty' })
  .max(4096, { error: 'must be at most 4096 characters' })
  .refine(
    (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
    { error: 'must be a PostgreSQL connection URL' },
  );

/** Matches the knowledge tenant slug contract without importing domain code. */
const restaurantIdSchema = z
  .string()
  .trim()
  .min(1, { error: 'must not be empty' })
  .max(64, { error: 'must be at most 64 characters' })
  .regex(/^[a-z0-9][a-z0-9_-]*$/, {
    error: 'must use lowercase letters, digits, underscores, or hyphens',
  })
  .default('tablemate_bistro');

const databaseEnvSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
});

/**
 * Cookie-signing secret. It is required only by the HTTP entry point, so the
 * terminal and Telegram interfaces still start without it.
 */
const webSessionSecretSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim().length === 0 ? undefined : value,
  z
    .string()
    .trim()
    .min(32, { error: 'must be at least 32 characters' })
    .max(4096, { error: 'must be at most 4096 characters' })
    .optional(),
);

/** Treats blank optional numbers as absent so defaults still apply. */
function optionalInteger(
  minimum: number,
  maximum: number,
  defaultValue: number,
) {
  return z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce
      .number()
      .int({ error: 'must be an integer' })
      .min(minimum, { error: `must be at least ${minimum}` })
      .max(maximum, { error: `must be at most ${maximum}` })
      .default(defaultValue),
  );
}

const envSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: z
    .string({ error: 'is required' })
    .trim()
    .min(1, { error: 'must not be empty' })
    .max(4096, { error: 'must be at most 4096 characters' }),
  GEMINI_MODEL: modelName,
  EMBEDDING_MODEL: optionalModelName,
  EMBEDDING_MAX_RETRIES: optionalInteger(0, 5, 2),
  EMBEDDING_TIMEOUT_MS: optionalInteger(1_000, 300_000, 60_000),
  DATABASE_URL: databaseUrlSchema,
  API_PORT: optionalInteger(1, 65_535, 3001),
  NODE_ENV: z
    .enum(['development', 'test', 'production'], {
      error: 'must be one of: development, test, production',
    })
    .default('development'),
  RESTAURANT_ID: restaurantIdSchema,
  WEB_SESSION_SECRET: webSessionSecretSchema,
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
    embeddingModel: env.EMBEDDING_MODEL,
    embeddingMaxRetries: env.EMBEDDING_MAX_RETRIES,
    embeddingTimeoutMs: env.EMBEDDING_TIMEOUT_MS,
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL,
    apiPort: env.API_PORT,
    isProduction: env.NODE_ENV === 'production',
    restaurantId: env.RESTAURANT_ID,
    webSessionSecret: env.WEB_SESSION_SECRET,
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

/** Fails fast for the HTTP entry point without requiring the secret elsewhere. */
export function requireWebSessionSecret(config: AppConfig): string {
  if (config.webSessionSecret === undefined) {
    throw new ConfigError([
      'WEB_SESSION_SECRET is required to run the HTTP API',
    ]);
  }

  return config.webSessionSecret;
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
