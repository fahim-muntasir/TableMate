import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

export { LOG_LEVELS };
export type { LogLevel };

export interface AppConfig {
  readonly googleApiKey: string;
  readonly geminiModel: string;
  readonly logLevel: LogLevel;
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

const envSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: z
    .string({ error: 'is required' })
    .trim()
    .min(1, { error: 'must not be empty' })
    .max(4096, { error: 'must be at most 4096 characters' }),
  GEMINI_MODEL: modelName,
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
  return {
    googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    logLevel: env.LOG_LEVEL,
  };
}

/**
 * Application entry-point loader. This is the only place that reads `.env`.
 */
export function loadConfig(): AppConfig {
  loadDotenv({ quiet: true });
  return parseEnv(process.env);
}
