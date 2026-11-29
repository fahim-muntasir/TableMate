import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  parseEnv,
  requireTelegramBotToken,
} from '../../../src/config/env.js';

const validEnv = {
  GOOGLE_GENERATIVE_AI_API_KEY: 'google-test-placeholder',
  GEMINI_MODEL: 'test-gemini-model',
  LOG_LEVEL: 'debug',
};

describe('parseEnv', () => {
  it('parses Gemini credentials, model, and log level', () => {
    expect(parseEnv(validEnv)).toEqual({
      googleApiKey: 'google-test-placeholder',
      geminiModel: 'test-gemini-model',
      logLevel: 'debug',
      telegramBotToken: undefined,
    });
  });

  it('defaults log level to info', () => {
    expect(parseEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: 'google-test-placeholder',
      GEMINI_MODEL: 'model-from-env',
    })).toEqual({
      googleApiKey: 'google-test-placeholder',
      geminiModel: 'model-from-env',
      logLevel: 'info',
      telegramBotToken: undefined,
    });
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

  it('trims the key and model', () => {
    const config = parseEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: '  google-test-placeholder  ',
      GEMINI_MODEL: '  model-from-env  ',
    });
    expect(config.googleApiKey).toBe('google-test-placeholder');
    expect(config.geminiModel).toBe('model-from-env');
  });

  it.each([
    [{ GEMINI_MODEL: 'model' }, 'GOOGLE_GENERATIVE_AI_API_KEY is required'],
    [{ GOOGLE_GENERATIVE_AI_API_KEY: 'key' }, 'GEMINI_MODEL is required'],
  ])('requires provider credentials and model configuration', (input, message) => {
    expect(() => parseEnv(input)).toThrow(message);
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
