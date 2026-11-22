import { describe, expect, it } from 'vitest';
import { ConfigError, parseEnv } from '../../../src/config/env.js';

const validEnv = {
  OPENAI_API_KEY: 'sk-test-placeholder',
  OPENAI_MODEL: 'gpt-test',
  LOG_LEVEL: 'debug',
  TRACING_ENABLED: 'true',
};

describe('parseEnv', () => {
  it('parses a complete environment', () => {
    expect(parseEnv(validEnv)).toEqual({
      openAiApiKey: 'sk-test-placeholder',
      openAiModel: 'gpt-test',
      logLevel: 'debug',
      tracingEnabled: true,
    });
  });

  it('applies defaults when optional values are absent', () => {
    const config = parseEnv({ OPENAI_API_KEY: 'sk-test-placeholder' });

    expect(config).toEqual({
      openAiApiKey: 'sk-test-placeholder',
      openAiModel: undefined,
      logLevel: 'info',
      tracingEnabled: false,
    });
  });

  it('trims surrounding whitespace from the key', () => {
    const config = parseEnv({ OPENAI_API_KEY: '  sk-test-placeholder  ' });

    expect(config.openAiApiKey).toBe('sk-test-placeholder');
  });

  it('rejects a missing key with a clear message', () => {
    expect(() => parseEnv({})).toThrow(ConfigError);

    try {
      parseEnv({});
      expect.unreachable('parseEnv should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).message).toContain(
        'OPENAI_API_KEY is required',
      );
      expect((error as ConfigError).issues).toContain(
        'OPENAI_API_KEY is required',
      );
    }
  });

  it('rejects a whitespace-only key', () => {
    expect(() => parseEnv({ OPENAI_API_KEY: '   ' })).toThrow(
      'OPENAI_API_KEY must not be empty',
    );
  });

  it('rejects an invalid log level and lists the allowed values', () => {
    try {
      parseEnv({ ...validEnv, LOG_LEVEL: 'verbose' });
      expect.unreachable('parseEnv should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const message = (error as ConfigError).message;
      expect(message).toContain(
        'LOG_LEVEL must be one of: debug, info, warn, error',
      );
      expect(message).not.toContain('verbose');
    }
  });

  it('accepts tracing flags case-insensitively', () => {
    expect(
      parseEnv({ OPENAI_API_KEY: 'sk-test-placeholder', TRACING_ENABLED: 'TRUE' })
        .tracingEnabled,
    ).toBe(true);
    expect(
      parseEnv({
        OPENAI_API_KEY: 'sk-test-placeholder',
        TRACING_ENABLED: 'False',
      }).tracingEnabled,
    ).toBe(false);
  });

  it('treats an empty tracing flag as the default', () => {
    expect(
      parseEnv({
        OPENAI_API_KEY: 'sk-test-placeholder',
        TRACING_ENABLED: '   ',
      }).tracingEnabled,
    ).toBe(false);
  });

  it('rejects a non-boolean tracing flag', () => {
    expect(() =>
      parseEnv({
        OPENAI_API_KEY: 'sk-test-placeholder',
        TRACING_ENABLED: '1',
      }),
    ).toThrow("TRACING_ENABLED must be 'true' or 'false'");
  });

  it('treats an empty model as unset', () => {
    expect(
      parseEnv({
        OPENAI_API_KEY: 'sk-test-placeholder',
        OPENAI_MODEL: '   ',
      }).openAiModel,
    ).toBeUndefined();
  });

  it('ignores unknown environment variables', () => {
    const config = parseEnv({
      ...validEnv,
      UNRELATED_SETTING: 'ignored',
      PATH: '/usr/bin',
    });

    expect(config).toEqual({
      openAiApiKey: 'sk-test-placeholder',
      openAiModel: 'gpt-test',
      logLevel: 'debug',
      tracingEnabled: true,
    });
  });

  it('never includes supplied secret values in error messages', () => {
    const secret = 'sk-super-secret-value-that-must-not-leak';

    try {
      parseEnv({ OPENAI_API_KEY: secret, LOG_LEVEL: 'verbose' });
      expect.unreachable('parseEnv should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).message).not.toContain(secret);
    }
  });
});
