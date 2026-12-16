import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  parseEnv,
  requireTelegramBotToken,
  requireWebOrigin,
  requireWebSessionSecret,
} from '../../../src/config/env.js';

const validEnv = {
  GOOGLE_GENERATIVE_AI_API_KEY: 'google-test-placeholder',
  GEMINI_MODEL: 'test-gemini-model',
  DATABASE_URL: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
  LOG_LEVEL: 'debug',
};

describe('parseEnv', () => {
  it('parses Gemini credentials, model, and log level', () => {
    expect(parseEnv(validEnv)).toEqual({
      googleApiKey: 'google-test-placeholder',
      geminiModel: 'test-gemini-model',
      embeddingModel: 'gemini-embedding-001',
      embeddingMaxRetries: 2,
      embeddingTimeoutMs: 60_000,
      databaseUrl: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
      logLevel: 'debug',
      apiPort: 3001,
      isProduction: false,
      restaurantId: 'tablemate_bistro',
      webSessionSecret: undefined,
      webOrigin: undefined,
      telegramBotToken: undefined,
    });
  });

  it('defaults log level to info', () => {
    expect(parseEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: 'google-test-placeholder',
      GEMINI_MODEL: 'model-from-env',
      DATABASE_URL: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
    })).toEqual({
      googleApiKey: 'google-test-placeholder',
      geminiModel: 'model-from-env',
      embeddingModel: 'gemini-embedding-001',
      embeddingMaxRetries: 2,
      embeddingTimeoutMs: 60_000,
      databaseUrl: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
      logLevel: 'info',
      apiPort: 3001,
      isProduction: false,
      restaurantId: 'tablemate_bistro',
      webSessionSecret: undefined,
      webOrigin: undefined,
      telegramBotToken: undefined,
    });
  });

  it('defaults the API port and accepts an override', () => {
    expect(parseEnv(validEnv).apiPort).toBe(3001);
    expect(parseEnv({ ...validEnv, API_PORT: '8080' }).apiPort).toBe(8080);
    expect(parseEnv({ ...validEnv, API_PORT: '' }).apiPort).toBe(3001);
  });

  it.each([
    ['0', 'API_PORT must be at least 1'],
    ['65536', 'API_PORT must be at most 65535'],
    ['3001.5', 'API_PORT must be an integer'],
    ['not-a-port', 'API_PORT'],
  ])('rejects an invalid API port', (value, message) => {
    expect(() => parseEnv({ ...validEnv, API_PORT: value })).toThrow(message);
  });

  it('parses and trims embedding configuration', () => {
    const config = parseEnv({
      ...validEnv,
      EMBEDDING_MODEL: '  gemini-embedding-test  ',
      EMBEDDING_MAX_RETRIES: '4',
      EMBEDDING_TIMEOUT_MS: '15000',
    });

    expect(config.embeddingModel).toBe('gemini-embedding-test');
    expect(config.embeddingMaxRetries).toBe(4);
    expect(config.embeddingTimeoutMs).toBe(15_000);
  });

  it('treats blank embedding settings as absent and applies defaults', () => {
    const config = parseEnv({
      ...validEnv,
      EMBEDDING_MODEL: '',
      EMBEDDING_MAX_RETRIES: '',
      EMBEDDING_TIMEOUT_MS: '',
    });

    expect(config.embeddingModel).toBe('gemini-embedding-001');
    expect(config.embeddingMaxRetries).toBe(2);
    expect(config.embeddingTimeoutMs).toBe(60_000);
  });

  it.each([
    [{ EMBEDDING_MAX_RETRIES: '6' }, 'EMBEDDING_MAX_RETRIES must be at most 5'],
    [{ EMBEDDING_MAX_RETRIES: '-1' }, 'EMBEDDING_MAX_RETRIES must be at least 0'],
    [{ EMBEDDING_MAX_RETRIES: '1.5' }, 'EMBEDDING_MAX_RETRIES must be an integer'],
    [{ EMBEDDING_TIMEOUT_MS: '999' }, 'EMBEDDING_TIMEOUT_MS must be at least 1000'],
    [{ EMBEDDING_TIMEOUT_MS: 'abc' }, 'EMBEDDING_TIMEOUT_MS'],
  ])('rejects invalid embedding settings', (overrides, message) => {
    expect(() => parseEnv({ ...validEnv, ...overrides })).toThrow(message);
  });

  it('defaults the knowledge restaurant and accepts a slug override', () => {
    expect(parseEnv(validEnv).restaurantId).toBe('tablemate_bistro');
    expect(
      parseEnv({ ...validEnv, RESTAURANT_ID: '  spice_garden  ' }).restaurantId,
    ).toBe('spice_garden');
  });

  it.each([
    ['', 'RESTAURANT_ID must not be empty'],
    ['Spice Garden', 'RESTAURANT_ID must use lowercase letters'],
    ['-leading', 'RESTAURANT_ID must use lowercase letters'],
  ])('rejects an invalid restaurant ID', (value, message) => {
    expect(() => parseEnv({ ...validEnv, RESTAURANT_ID: value })).toThrow(message);
  });

  it('parses and trims an optional Telegram bot token', () => {
    const config = parseEnv({
      ...validEnv,
      TELEGRAM_BOT_TOKEN: '  telegram-test-placeholder  ',
    });

    expect(config.telegramBotToken).toBe('telegram-test-placeholder');
  });

  it('treats a blank Telegram token as absent for terminal-only startup', () => {
    expect(parseEnv({ ...validEnv, TELEGRAM_BOT_TOKEN: '   ' }).telegramBotToken).toBeUndefined();
  });

  it('requires a Telegram token only when the Telegram interface is selected', () => {
    const terminalConfig = parseEnv(validEnv);
    expect(() => requireTelegramBotToken(terminalConfig)).toThrow(
      'TELEGRAM_BOT_TOKEN is required',
    );

    const telegramConfig = parseEnv({
      ...validEnv,
      TELEGRAM_BOT_TOKEN: 'telegram-test-placeholder',
    });
    expect(requireTelegramBotToken(telegramConfig)).toBe('telegram-test-placeholder');
  });

  it('parses an optional web session secret and requires it only for HTTP', () => {
    const secret = 'web-session-secret-that-is-long-enough';
    const apiConfig = parseEnv({ ...validEnv, WEB_SESSION_SECRET: secret });

    expect(apiConfig.webSessionSecret).toBe(secret);
    expect(requireWebSessionSecret(apiConfig)).toBe(secret);
    expect(() => requireWebSessionSecret(parseEnv(validEnv))).toThrow(
      'WEB_SESSION_SECRET is required',
    );
  });

  it('treats a blank web session secret as absent', () => {
    expect(
      parseEnv({ ...validEnv, WEB_SESSION_SECRET: '   ' }).webSessionSecret,
    ).toBeUndefined();
  });

  it('rejects a web session secret shorter than 32 characters', () => {
    expect(() =>
      parseEnv({ ...validEnv, WEB_SESSION_SECRET: 'too-short' }),
    ).toThrow('WEB_SESSION_SECRET must be at least 32 characters');
  });

  it('parses, normalizes, and requires the web origin only for HTTP', () => {
    const config = parseEnv({
      ...validEnv,
      WEB_ORIGIN: 'HTTP://LocalHost:3000',
    });

    expect(config.webOrigin).toBe('http://localhost:3000');
    expect(requireWebOrigin(config)).toBe('http://localhost:3000');
    expect(() => requireWebOrigin(parseEnv(validEnv))).toThrow(
      'WEB_ORIGIN is required',
    );
  });

  it('drops a default port and keeps an explicit one', () => {
    expect(
      parseEnv({ ...validEnv, WEB_ORIGIN: 'https://tablemate.example:443' })
        .webOrigin,
    ).toBe('https://tablemate.example');
    expect(
      parseEnv({ ...validEnv, WEB_ORIGIN: 'http://localhost:3000' }).webOrigin,
    ).toBe('http://localhost:3000');
  });

  it('treats a blank web origin as absent', () => {
    expect(parseEnv({ ...validEnv, WEB_ORIGIN: '   ' }).webOrigin).toBeUndefined();
  });

  it.each([
    ['tablemate.example', 'must be an absolute http(s) origin'],
    ['ftp://tablemate.example', 'must use the http or https scheme'],
    ['javascript:alert(1)', 'must use the http or https scheme'],
    ['http://user:secret@tablemate.example', 'must not include credentials'],
    ['http://tablemate.example/app', 'must be an origin without a path'],
    ['http://tablemate.example?x=1', 'must be an origin without a path'],
    ['http://tablemate.example#top', 'must be an origin without a path'],
  ])('rejects an unsupported web origin %s', (value, message) => {
    expect(() => parseEnv({ ...validEnv, WEB_ORIGIN: value })).toThrow(message);
  });

  it('accepts a trailing slash as the empty path of an origin', () => {
    expect(
      parseEnv({ ...validEnv, WEB_ORIGIN: 'http://localhost:3000/' }).webOrigin,
    ).toBe('http://localhost:3000');
  });

  it('derives the production flag from NODE_ENV', () => {
    expect(parseEnv(validEnv).isProduction).toBe(false);
    expect(parseEnv({ ...validEnv, NODE_ENV: 'test' }).isProduction).toBe(false);
    expect(parseEnv({ ...validEnv, NODE_ENV: 'production' }).isProduction).toBe(
      true,
    );
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => parseEnv({ ...validEnv, NODE_ENV: 'staging' })).toThrow(
      'NODE_ENV must be one of',
    );
  });

  it('trims the key and model', () => {
    const config = parseEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: '  google-test-placeholder  ',
      GEMINI_MODEL: '  model-from-env  ',
      DATABASE_URL: '  postgresql://tablemate:tablemate@localhost:5432/tablemate  ',
    });
    expect(config.googleApiKey).toBe('google-test-placeholder');
    expect(config.geminiModel).toBe('model-from-env');
    expect(config.databaseUrl).toBe(
      'postgresql://tablemate:tablemate@localhost:5432/tablemate',
    );
  });

  it.each([
    [
      {
        GEMINI_MODEL: 'model',
        DATABASE_URL: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
      },
      'GOOGLE_GENERATIVE_AI_API_KEY is required',
    ],
    [
      {
        GOOGLE_GENERATIVE_AI_API_KEY: 'key',
        DATABASE_URL: 'postgresql://tablemate:tablemate@localhost:5432/tablemate',
      },
      'GEMINI_MODEL is required',
    ],
  ])('requires provider credentials and model configuration', (input, message) => {
    expect(() => parseEnv(input)).toThrow(message);
  });

  it('requires a PostgreSQL database URL', () => {
    expect(() => parseEnv({ ...validEnv, DATABASE_URL: undefined })).toThrow(
      'DATABASE_URL is required',
    );
    expect(() =>
      parseEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/tablemate' }),
    ).toThrow('must be a PostgreSQL connection URL');
  });

  it('does not expose the database URL value in config errors', () => {
    const secretUrl = 'postgresql://tablemate:super-secret@localhost:5432/tablemate';
    try {
      parseEnv({ ...validEnv, DATABASE_URL: secretUrl, LOG_LEVEL: 'verbose' });
      expect.unreachable('parseEnv should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).message).not.toContain('super-secret');
    }
  });

  it('rejects empty credentials and model identifiers', () => {
    expect(() => parseEnv({ ...validEnv, GOOGLE_GENERATIVE_AI_API_KEY: ' ' })).toThrow('must not be empty');
    expect(() => parseEnv({ ...validEnv, GEMINI_MODEL: ' ' })).toThrow('must not be empty');
  });

  it('does not expose supplied key values in config errors', () => {
    const secret = 'google-secret-that-must-not-leak';
    try {
      parseEnv({ ...validEnv, GOOGLE_GENERATIVE_AI_API_KEY: secret, LOG_LEVEL: 'verbose' });
      expect.unreachable('parseEnv should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).message).not.toContain(secret);
    }
  });
});
