/**
 * Named admission budgets for the customer API.
 *
 * Every budget is in-process state. TableMate runs as one long-lived API process
 * (ADR-008, ADR-029), so a shared counter store such as Redis is neither needed
 * nor allowed. A restart resets all budgets, which is an accepted trade-off.
 *
 * Chat turns are the expensive request: one turn can call the model and several
 * tools. Everything else is cheap but can still grow database rows or log
 * volume, so reads and non-chat writes get their own generous ceilings.
 */
import type { TokenBucketLimit } from './rate-limiter.js';

export interface RateLimitPolicy {
  /** Chat turns per guest identity. */
  readonly chatGuest: TokenBucketLimit;
  /** Chat turns per socket peer; see ADR-050 for the proxy consequence. */
  readonly chatIp: TokenBucketLimit;
  /** Non-chat state-changing calls per guest identity. */
  readonly mutationGuest: TokenBucketLimit;
  /** Non-chat state-changing calls per socket peer. */
  readonly mutationIp: TokenBucketLimit;
  /** Guest-session creation per socket peer; each call may insert rows. */
  readonly sessionCreateIp: TokenBucketLimit;
  /** Authenticated GET reads per guest identity. */
  readonly readGuest: TokenBucketLimit;
  /** GET reads per socket peer. */
  readonly readIp: TokenBucketLimit;
}

const ONE_MINUTE_MS = 60_000;

/**
 * Initial defaults approved for Milestone 1G. They are deliberately generous for
 * one restaurant and one demo process; a deployment that needs different values
 * changes this table rather than adding environment knobs.
 */
export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
  chatGuest: { capacity: 8, windowMs: ONE_MINUTE_MS },
  chatIp: { capacity: 40, windowMs: ONE_MINUTE_MS },
  mutationGuest: { capacity: 30, windowMs: ONE_MINUTE_MS },
  mutationIp: { capacity: 120, windowMs: ONE_MINUTE_MS },
  sessionCreateIp: { capacity: 10, windowMs: ONE_MINUTE_MS },
  readGuest: { capacity: 120, windowMs: ONE_MINUTE_MS },
  readIp: { capacity: 600, windowMs: ONE_MINUTE_MS },
};

export type RateLimitScope = 'guest' | 'ip';

export interface RateLimitRule {
  readonly name: keyof RateLimitPolicy;
  readonly scope: RateLimitScope;
  readonly limit: TokenBucketLimit;
}

/**
 * Resolves the budgets one request consumes. `path` must already be stripped of
 * its query string, and only `/api/` paths are limited; the health probe stays
 * unmetered.
 */
export function resolveRateLimitRules(
  method: string,
  path: string,
  policy: RateLimitPolicy = DEFAULT_RATE_LIMIT_POLICY,
): readonly RateLimitRule[] {
  if (!path.startsWith('/api/')) {
    return [];
  }

  const upperMethod = method.toUpperCase();

  if (upperMethod === 'POST' && path === '/api/v1/messages') {
    return [
      { name: 'chatGuest', scope: 'guest', limit: policy.chatGuest },
      { name: 'chatIp', scope: 'ip', limit: policy.chatIp },
    ];
  }

  if (
    upperMethod === 'POST' ||
    upperMethod === 'PUT' ||
    upperMethod === 'PATCH' ||
    upperMethod === 'DELETE'
  ) {
    const rules: RateLimitRule[] = [
      { name: 'mutationGuest', scope: 'guest', limit: policy.mutationGuest },
      { name: 'mutationIp', scope: 'ip', limit: policy.mutationIp },
    ];

    // Creating a guest row and its session is the cheapest way to grow storage
    // without an identity, so it gets its own peer-scoped ceiling.
    if (upperMethod === 'POST' && path === '/api/v1/sessions') {
      rules.push({
        name: 'sessionCreateIp',
        scope: 'ip',
        limit: policy.sessionCreateIp,
      });
    }

    return rules;
  }

  return [
    { name: 'readGuest', scope: 'guest', limit: policy.readGuest },
    { name: 'readIp', scope: 'ip', limit: policy.readIp },
  ];
}

/**
 * Bucket keys are namespaced by rule so two budgets with the same identity never
 * share tokens. The identity itself is never logged or returned.
 */
export function rateLimitKey(rule: RateLimitRule, identity: string): string {
  return `${rule.name}:${rule.scope}:${identity}`;
}

/**
 * Normalizes the socket peer address. Node reports IPv4 peers of a dual-stack
 * listener as `::ffff:a.b.c.d`; without this, one client could appear to hold two
 * unrelated budgets across representations. Only the socket address is accepted:
 * forwarding headers are client-controlled and are never read.
 */
export function normalizePeerAddress(address: string): string {
  const trimmed = address.trim().toLowerCase();
  if (trimmed.length === 0) {
    return 'unknown';
  }
  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
}
