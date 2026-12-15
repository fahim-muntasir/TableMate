import { describe, expect, it } from 'vitest';
import { formatDateTime } from '../lib/format/datetime';

describe('formatDateTime', () => {
  it('formats an ISO timestamp for display', () => {
    const formatted = formatDateTime('2026-12-14T06:05:00.000Z');

    expect(formatted).not.toBe('2026-12-14T06:05:00.000Z');
    expect(formatted).toContain('2026');
  });

  it('returns the raw value when the date is invalid', () => {
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
  });
});
