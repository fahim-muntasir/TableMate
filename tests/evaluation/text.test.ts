import { describe, expect, it } from 'vitest';
import {
  containsNormalized,
  includesAnyNormalized,
  mean,
  normalizeForMatch,
  percentile,
  roundMetric,
  safeSnippet,
  uniqueStrings,
} from '../../evaluation/text.js';

describe('evaluation text helpers', () => {
  it('normalizes typographic quotes, casing, and punctuation', () => {
    expect(normalizeForMatch('“The Policy”—is here!')).toBe(
      'the policy is here',
    );
  });

  it('matches a phrase regardless of formatting', () => {
    expect(containsNormalized('Open Monday to Saturday', 'monday to saturday')).toBe(
      true,
    );
    expect(containsNormalized('Open Monday to Saturday', 'Sunday')).toBe(false);
    expect(containsNormalized('anything', '')).toBe(false);
  });

  it('returns the first matching needle', () => {
    expect(includesAnyNormalized('Delivery within 5 km', ['8 km', '5 km'])).toBe(
      '5 km',
    );
    expect(includesAnyNormalized('Delivery within 5 km', ['8 km'])).toBeNull();
  });

  it('deduplicates strings while preserving order', () => {
    expect(uniqueStrings(['a', 'b', 'a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
  });

  it('collapses whitespace and truncates long snippets', () => {
    expect(safeSnippet('  a   b  ')).toBe('a b');
    expect(safeSnippet('abcdefghij', 5)).toBe('abcd…');
    expect(safeSnippet('abcdefghij', 50)).toBe('abcdefghij');
  });

  it('rounds metrics to four decimals and guards non-finite values', () => {
    expect(roundMetric(1 / 3)).toBe(0.3333);
    expect(roundMetric(Number.NaN)).toBe(0);
    expect(roundMetric(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('computes nearest-rank percentiles and means', () => {
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([10, 30, 20], 0.5)).toBe(20);
    expect(percentile([10, 30, 20], 0.95)).toBe(30);
    expect(percentile([10, 30, 20], 0)).toBe(10);
    expect(mean([])).toBe(0);
    expect(mean([10, 30, 20])).toBe(20);
  });
});
