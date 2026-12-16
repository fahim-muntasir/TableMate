import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RATE_LIMIT_POLICY,
  normalizePeerAddress,
  rateLimitKey,
  resolveRateLimitRules,
} from '../../../src/http/rate-limit-policy.js';

function names(method: string, path: string): readonly string[] {
  return resolveRateLimitRules(method, path).map((rule) => `${rule.name}:${rule.scope}`);
}

describe('rate limit rules', () => {
  it('meters chat turns per guest and per peer', () => {
    expect(names('POST', '/api/v1/messages')).toEqual([
      'chatGuest:guest',
      'chatIp:ip',
    ]);
  });

  it('meters other writes per guest and per peer', () => {
    expect(names('POST', '/api/v1/session/reset')).toEqual([
      'mutationGuest:guest',
      'mutationIp:ip',
    ]);
    expect(names('POST', '/api/v1/cart/items')).toEqual([
      'mutationGuest:guest',
      'mutationIp:ip',
    ]);
    expect(names('PATCH', '/api/v1/cart/items/margherita_pizza')).toEqual([
      'mutationGuest:guest',
      'mutationIp:ip',
    ]);
    expect(names('DELETE', '/api/v1/cart/items/margherita_pizza')).toEqual([
      'mutationGuest:guest',
      'mutationIp:ip',
    ]);
  });

  it('adds a peer-scoped budget to guest-session creation', () => {
    expect(names('POST', '/api/v1/sessions')).toEqual([
      'mutationGuest:guest',
      'mutationIp:ip',
      'sessionCreateIp:ip',
    ]);
  });

  it('meters reads per guest and per peer', () => {
    expect(names('GET', '/api/v1/menu')).toEqual([
      'readGuest:guest',
      'readIp:ip',
    ]);
    expect(names('GET', '/api/v1/cart')).toEqual(['readGuest:guest', 'readIp:ip']);
    expect(names('HEAD', '/api/v1/restaurant')).toEqual([
      'readGuest:guest',
      'readIp:ip',
    ]);
  });

  it('leaves non-API routes unmetered', () => {
    expect(names('GET', '/health')).toEqual([]);
    expect(names('POST', '/health')).toEqual([]);
    expect(names('GET', '/')).toEqual([]);
  });

  it('resolves the configured limits from the policy', () => {
    const [, chatIp] = resolveRateLimitRules('POST', '/api/v1/messages');
    expect(chatIp?.limit).toBe(DEFAULT_RATE_LIMIT_POLICY.chatIp);
  });
});

describe('rate limit keys', () => {
  it('namespaces every budget so tokens never leak between rules', () => {
    const rules = resolveRateLimitRules('POST', '/api/v1/messages');
    const keys = rules.map((rule) => rateLimitKey(rule, 'identity'));

    expect(keys).toEqual([
      'chatGuest:guest:identity',
      'chatIp:ip:identity',
    ]);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('peer address normalization', () => {
  it('unwraps an IPv4-mapped peer address', () => {
    expect(normalizePeerAddress('::ffff:203.0.113.9')).toBe('203.0.113.9');
  });

  it('trims and lowercases plain addresses', () => {
    expect(normalizePeerAddress('  2001:DB8::1  ')).toBe('2001:db8::1');
    expect(normalizePeerAddress('127.0.0.1')).toBe('127.0.0.1');
  });

  it('falls back to a shared key for an empty peer address', () => {
    expect(normalizePeerAddress('   ')).toBe('unknown');
  });
});

describe('default policy', () => {
  it('keeps a positive capacity and window for every budget', () => {
    for (const limit of Object.values(DEFAULT_RATE_LIMIT_POLICY)) {
      expect(limit.capacity).toBeGreaterThan(0);
      expect(limit.windowMs).toBeGreaterThan(0);
    }
  });

  it('keeps the peer ceiling above the per-guest ceiling', () => {
    expect(DEFAULT_RATE_LIMIT_POLICY.chatIp.capacity).toBeGreaterThan(
      DEFAULT_RATE_LIMIT_POLICY.chatGuest.capacity,
    );
    expect(DEFAULT_RATE_LIMIT_POLICY.mutationIp.capacity).toBeGreaterThan(
      DEFAULT_RATE_LIMIT_POLICY.mutationGuest.capacity,
    );
    expect(DEFAULT_RATE_LIMIT_POLICY.readIp.capacity).toBeGreaterThan(
      DEFAULT_RATE_LIMIT_POLICY.readGuest.capacity,
    );
  });
});
